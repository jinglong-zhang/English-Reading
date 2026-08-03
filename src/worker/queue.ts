import type { MessageBatch } from "@cloudflare/workers-types";
import type { QueueMessage } from "../shared/types";
import type { Env } from "./env";
import { createSpeech, recognizeImage, structuredResponse } from "./ai";
import { buildArticleAudioTrack } from "./audioTrack";
import {
  estimateArticleMicroUsd,
  recordUsage,
  releaseReservation,
  reserveBudget
} from "./budget";
import { getObject, putObject } from "./objectStore";

const PAGE_PROCESSING_CONCURRENCY = 3;

const extractionSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    title: { type: "string" },
    paragraphs: { type: "array", items: { type: "string" } }
  },
  required: ["title", "paragraphs"]
};

const translationSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    translations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          id: { type: "string" },
          translationZh: { type: "string" }
        },
        required: ["id", "translationZh"]
      }
    }
  },
  required: ["translations"]
};

const titleTranslationSchema = {
  type: "object",
  additionalProperties: false,
  properties: { translationZh: { type: "string" } },
  required: ["translationZh"]
};

function cleanParagraphs(values: string[]) {
  return values
    .map((value) => value.replace(/\s+/g, " ").trim())
    .filter((value) => value.length > 1);
}

function splitSentences(text: string) {
  const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
  return [...segmenter.segment(text)]
    .map((part) => part.segment.trim())
    .filter(Boolean);
}

async function claimJob(env: Env, message: QueueMessage) {
  const item = message.sentenceId || "";
  const id = `${message.articleId}:${message.step}:${item}`;
  await env.DB.prepare(
    "INSERT OR IGNORE INTO jobs(id,article_id,step,item_id,status) VALUES (?,?,?,?, 'queued')"
  )
    .bind(id, message.articleId, message.step, item)
    .run();
  const result = await env.DB.prepare(
    "UPDATE jobs SET status='processing',attempts=attempts+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status IN ('queued','failed')"
  )
    .bind(id)
    .run();
  return { id, claimed: Number(result.meta.changes || 0) > 0 };
}

async function completeJob(env: Env, id: string) {
  await env.DB.prepare(
    "UPDATE jobs SET status='completed',error_message=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?"
  )
    .bind(id)
    .run();
}

async function failJob(
  env: Env,
  id: string,
  articleId: string,
  step: QueueMessage["step"],
  error: unknown
) {
  const message = error instanceof Error ? error.message : String(error);
  const job = await env.DB.prepare("SELECT attempts FROM jobs WHERE id=?")
    .bind(id)
    .first<{ attempts: number }>();
  const articleStatus = step === "voice" && Number(job?.attempts || 0) < 3 ? "voicing" : "failed";
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE jobs SET status='failed',error_message=?,updated_at=CURRENT_TIMESTAMP WHERE id=?"
    ).bind(message.slice(0, 500), id),
    env.DB.prepare(
      "UPDATE articles SET status=?,error_message=?,updated_at=CURRENT_TIMESTAMP WHERE id=?"
    ).bind(articleStatus, articleStatus === "failed" ? message.slice(0, 500) : null, articleId)
  ]);
}

async function extract(env: Env, message: QueueMessage) {
  await env.DB.prepare(
    "UPDATE articles SET status='extracting',error_message=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND owner_email=?"
  )
    .bind(message.articleId, message.ownerEmail)
    .run();
  const pages = await env.DB.prepare(
    "SELECT id,position,mime_type,extracted_text,r2_key FROM pages WHERE article_id=? ORDER BY position"
  )
    .bind(message.articleId)
    .all<{
      id: string;
      position: number;
      mime_type: string;
      extracted_text: string | null;
      r2_key: string | null;
    }>();

  const processPage = async (page: (typeof pages.results)[number]) => {
    let pageText = page.extracted_text?.trim() || "";
    if (!pageText && page.r2_key) {
      const object = await getObject(env, page.r2_key);
      if (!object) throw new Error(`第 ${page.position + 1} 页文件不存在`);
      const ocr = await recognizeImage(env, object.body, page.mime_type);
      pageText = ocr.text;
      await recordUsage(
        env,
        message.ownerEmail,
        message.articleId,
        "text",
        ocr.inputTokens + ocr.outputTokens * 4,
        `ocr:${message.articleId}:${page.id}`,
        ocr.inputTokens,
        ocr.outputTokens
      );
    }
    if (!pageText) throw new Error(`第 ${page.position + 1} 页没有可识别的文字`);
    const prompt = `Clean and reconstruct the English magazine page below. Remove headers, footers, page numbers, vocabulary lists and captions unrelated to the article. Repair line-break hyphenation and preserve paragraph order. When LEFT/RIGHT column labels exist, use the English column as the source article and do not mix the Chinese translation into it. Return the likely article title only on the first page and body paragraphs.\n\nPAGE TEXT:\n${pageText}`;
    const result = await structuredResponse<{ title: string; paragraphs: string[] }>(env, {
      prompt,
      schemaName: "article_page_extraction",
      schema: extractionSchema
    });
    await recordUsage(
      env,
      message.ownerEmail,
      message.articleId,
      "text",
      result.inputTokens + result.outputTokens * 6,
      `extract:${message.articleId}:${page.id}`,
      result.inputTokens,
      result.outputTokens
    );
    return {
      title: result.data.title.trim(),
      paragraphs: cleanParagraphs(result.data.paragraphs)
    };
  };

  const processedPages: Array<{ title: string; paragraphs: string[] }> = [];
  for (let index = 0; index < pages.results.length; index += PAGE_PROCESSING_CONCURRENCY) {
    processedPages.push(
      ...(await Promise.all(
        pages.results.slice(index, index + PAGE_PROCESSING_CONCURRENCY).map(processPage)
      ))
    );
  }
  const title = processedPages.find((page) => page.title)?.title || "";
  const allParagraphs = processedPages.flatMap((page) => page.paragraphs);

  if (!allParagraphs.length) throw new Error("没有识别到可用的英文正文");
  const statements = [
    env.DB.prepare("DELETE FROM paragraphs WHERE article_id=?").bind(message.articleId),
    ...allParagraphs.map((text, index) =>
      env.DB.prepare(
        "INSERT INTO paragraphs(id,article_id,position,source_text) VALUES (?,?,?,?)"
      ).bind(crypto.randomUUID(), message.articleId, index, text)
    ),
    env.DB.prepare(
      "UPDATE articles SET title=CASE WHEN title='未命名外刊' THEN ? ELSE title END,status='queued',error_message=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?"
    ).bind(title || "未命名外刊", message.articleId),
    env.DB.prepare(
      "INSERT OR IGNORE INTO jobs(id,article_id,step,item_id,status) VALUES (?,?, 'translate','', 'queued')"
    ).bind(`${message.articleId}:translate:`, message.articleId)
  ];
  await env.DB.batch(statements);
  const characterCount = allParagraphs.reduce((total, text) => total + text.length, 0);
  await reserveBudget(
    env,
    message.ownerEmail,
    message.articleId,
    estimateArticleMicroUsd(characterCount, pages.results.length)
  );
  await env.PROCESSING_QUEUE.send({
    step: "translate",
    articleId: message.articleId,
    ownerEmail: message.ownerEmail
  });
}

async function translate(env: Env, message: QueueMessage) {
  await env.DB.prepare(
    "UPDATE articles SET status='translating',error_message=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?"
  )
    .bind(message.articleId)
    .run();
  const article = await env.DB.prepare(
    "SELECT title,title_zh AS titleZh FROM articles WHERE id=?"
  )
    .bind(message.articleId)
    .first<{ title: string; titleZh: string | null }>();
  if (!article) throw new Error("文章不存在");
  if (!article.titleZh?.trim()) {
    const titleResult = await structuredResponse<{ translationZh: string }>(env, {
      prompt: `Translate this English magazine article title into concise, natural Simplified Chinese. Preserve the original meaning and tone. Return only the translation field. Do not add quotation marks or commentary.\n\nTITLE: ${article.title}`,
      schemaName: "article_title_translation",
      schema: titleTranslationSchema,
      model: "qwen3.5-flash"
    });
    const titleZh = titleResult.data.translationZh?.trim();
    if (!titleZh) throw new Error("标题翻译未返回");
    await env.DB.prepare(
      "UPDATE articles SET title_zh=?,updated_at=CURRENT_TIMESTAMP WHERE id=?"
    )
      .bind(titleZh, message.articleId)
      .run();
    await recordUsage(
      env,
      message.ownerEmail,
      message.articleId,
      "text",
      titleResult.inputTokens + titleResult.outputTokens * 6,
      `translate:${message.articleId}:title`,
      titleResult.inputTokens,
      titleResult.outputTokens
    );
  }
  const paragraphs = await env.DB.prepare(
    "SELECT id,position,source_text,translation_zh FROM paragraphs WHERE article_id=? ORDER BY position"
  )
    .bind(message.articleId)
    .all<{ id: string; position: number; source_text: string; translation_zh: string | null }>();
  if (!paragraphs.results.length) throw new Error("文章没有可翻译的段落");

  const missing = paragraphs.results.filter((paragraph) => !paragraph.translation_zh?.trim());
  for (let index = 0; index < missing.length; index += 4) {
    const batch = missing.slice(index, index + 4);
    const translateItems = async (items: typeof batch, usageSuffix: string) => {
      const result = await structuredResponse<{
        translations: Array<{ id: string; translationZh: string }>;
      }>(env, {
        prompt:
          "Translate every supplied English magazine paragraph into natural, accurate Simplified Chinese. Return exactly one translation for every supplied id and keep each id unchanged. Preserve names, numbers and nuance. Do not add commentary.\n\n" +
          JSON.stringify(items.map((p) => ({ id: p.id, text: p.source_text }))),
        schemaName: "article_translation",
        schema: translationSchema
      });
      const map = new Map(
        result.data.translations
          .filter((item) => item.translationZh?.trim())
          .map((item) => [item.id, item.translationZh.trim()])
      );
      for (const item of items) {
        const translated = map.get(item.id);
        if (translated) {
          item.translation_zh = translated;
          await env.DB.prepare(
            "UPDATE paragraphs SET translation_zh=?,updated_at=CURRENT_TIMESTAMP WHERE id=?"
          )
            .bind(translated, item.id)
            .run();
        }
      }
      await recordUsage(
        env,
        message.ownerEmail,
        message.articleId,
        "text",
        result.inputTokens + result.outputTokens * 6,
        `translate:${message.articleId}:${usageSuffix}`,
        result.inputTokens,
        result.outputTokens
      );
      return items.filter((item) => !item.translation_zh?.trim());
    };

    const stillMissing = await translateItems(batch, `batch-${Math.floor(index / 4)}`);
    for (const item of stillMissing) {
      const unresolved = await translateItems([item], `paragraph-${item.id}`);
      if (unresolved.length) throw new Error(`第 ${item.position + 1} 段翻译未返回`);
    }
  }

  const statements: D1PreparedStatement[] = [
    env.DB.prepare("DELETE FROM sentences WHERE article_id=?").bind(message.articleId)
  ];
  const voiceMessages: QueueMessage[] = [];
  for (const paragraph of paragraphs.results) {
    if (!paragraph.translation_zh?.trim()) throw new Error(`第 ${paragraph.position + 1} 段尚未翻译`);
    const sentences = splitSentences(paragraph.source_text);
    sentences.forEach((sourceText, position) => {
      const sentenceId = crypto.randomUUID();
      statements.push(
        env.DB.prepare(
          "INSERT INTO sentences(id,paragraph_id,article_id,position,source_text) VALUES (?,?,?,?,?)"
        ).bind(sentenceId, paragraph.id, message.articleId, position, sourceText)
      );
      voiceMessages.push({
        step: "voice",
        articleId: message.articleId,
        ownerEmail: message.ownerEmail,
        sentenceId
      });
    });
  }
  statements.push(
    env.DB.prepare(
      "UPDATE articles SET status='voicing',error_message=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?"
    ).bind(message.articleId)
  );
  await env.DB.batch(statements);
  for (let index = 0; index < voiceMessages.length; index += 100) {
    await env.PROCESSING_QUEUE.sendBatch(
      voiceMessages.slice(index, index + 100).map((body) => ({ body }))
    );
  }
  if (!voiceMessages.length) {
    await env.DB.prepare("UPDATE articles SET status='ready' WHERE id=?")
      .bind(message.articleId)
      .run();
    await releaseReservation(env, message.ownerEmail, message.articleId);
  }
}

async function voice(env: Env, message: QueueMessage) {
  if (!message.sentenceId) throw new Error("语音任务缺少句子编号");
  const sentence = await env.DB.prepare(
    `SELECT s.source_text,s.audio_status,s.voice_revision,a.owner_email,st.voice
     FROM sentences s JOIN articles a ON a.id=s.article_id
     JOIN settings st ON st.owner_email=a.owner_email
     WHERE s.id=? AND s.article_id=?`
  )
    .bind(message.sentenceId, message.articleId)
    .first<{
      source_text: string;
      audio_status: string;
      voice_revision: number;
      owner_email: string;
      voice: "nova" | "fable";
    }>();
  if (!sentence) throw new Error("句子不存在");
  if (sentence.audio_status !== "ready") {
    await env.DB.prepare("UPDATE sentences SET audio_status='processing' WHERE id=?")
      .bind(message.sentenceId)
      .run();
    const audio = await createSpeech(env, sentence.source_text, sentence.voice);
    const key = `audio/${sentence.owner_email}/${message.articleId}/${message.sentenceId}.${audio.extension}`;
    await putObject(env, key, audio.bytes, audio.contentType);
    await env.DB.prepare(
      "UPDATE sentences SET audio_r2_key=?,audio_status='ready' WHERE id=?"
    )
      .bind(key, message.sentenceId)
      .run();
    await recordUsage(
      env,
      message.ownerEmail,
      message.articleId,
      "speech",
      audio.characters * 12,
      `voice:${message.sentenceId}:${sentence.voice_revision}`,
      audio.characters
    );
  }
  const remaining = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM sentences WHERE article_id=? AND audio_status!='ready'"
  )
    .bind(message.articleId)
    .first<{ count: number }>();
  if (Number(remaining?.count || 0) === 0) {
    const article = await env.DB.prepare("SELECT audio_track_key AS audioTrackKey FROM articles WHERE id=?")
      .bind(message.articleId)
      .first<{ audioTrackKey: string | null }>();
    if (!article?.audioTrackKey) {
      await buildArticleAudioTrack(env, message.articleId, message.ownerEmail);
    }
    await env.DB.prepare(
      "UPDATE articles SET status='ready',error_message=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?"
    )
      .bind(message.articleId)
      .run();
    await releaseReservation(env, message.ownerEmail, message.articleId);
  }
}

async function processMessage(env: Env, message: QueueMessage) {
  const job = await claimJob(env, message);
  if (!job.claimed) return;
  try {
    if (message.step === "extract") await extract(env, message);
    if (message.step === "translate") await translate(env, message);
    if (message.step === "voice") await voice(env, message);
    await completeJob(env, job.id);
  } catch (error) {
    await failJob(env, job.id, message.articleId, message.step, error);
    throw error;
  }
}

export async function handleQueue(batch: MessageBatch<QueueMessage>, env: Env) {
  for (const message of batch.messages) {
    try {
      await processMessage(env, message.body);
      message.ack();
    } catch {
      message.retry({ delaySeconds: 10 });
    }
  }
}
