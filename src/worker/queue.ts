import type { MessageBatch } from "@cloudflare/workers-types";
import type { QueueMessage } from "../shared/types";
import type { Env } from "./env";
import { createSpeech, recognizeImage, recognizeSourceChineseTitle, structuredResponse } from "./ai";
import { createArticleNarration, type NarrationSentence } from "./articleNarration";
import { buildArticleAudioTrack } from "./audioTrack";
import {
  estimateArticleMicroUsd,
  recordUsage,
  releaseReservation,
  reserveBudget
} from "./budget";
import { deleteObjects, getObject, putObject } from "./objectStore";
import { loadDictionaryBundle } from "./dictionaryCache";
import { cleanSourceChineseTitle } from "./sourceTitle";
import { refreshArticleFigures } from "./discovery";

const PAGE_PROCESSING_CONCURRENCY = 3;
const GLOSSARY_WORD_LIMIT = 120;
const GLOSSARY_BATCH_SIZE = 20;
const DICTIONARY_PREWARM_CONCURRENCY = 3;

const extractionSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    title: { type: "string" },
    sourceTitleZh: { type: "string" },
    paragraphs: { type: "array", items: { type: "string" } }
  },
  required: ["title", "sourceTitleZh", "paragraphs"]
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

const glossarySelectionSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    words: {
      type: "array",
      maxItems: GLOSSARY_WORD_LIMIT,
      items: { type: "string" }
    }
  },
  required: ["words"]
};

const glossarySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    entries: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          sentenceId: { type: "string" },
          word: { type: "string" },
          lemma: { type: "string" },
          ipa: { type: "string" },
          partOfSpeech: { type: "string" },
          formLabel: { type: "string" },
          definitionsZh: {
            type: "array",
            minItems: 1,
            maxItems: 4,
            items: { type: "string" }
          }
        },
        required: [
          "sentenceId",
          "word",
          "lemma",
          "ipa",
          "partOfSpeech",
          "formLabel",
          "definitionsZh"
        ]
      }
    }
  },
  required: ["entries"]
};

const COMMON_LOOKUP_WORDS = new Set([
  "about", "after", "again", "also", "another", "because", "before", "being", "between",
  "could", "does", "doing", "during", "every", "first", "from", "have", "having", "into",
  "itself", "more", "most", "much", "must", "only", "other", "over", "same", "should",
  "some", "such", "than", "that", "their", "them", "then", "there", "these", "they", "this",
  "those", "through", "under", "very", "what", "when", "where", "which", "while", "will",
  "with", "would", "your"
]);

const CONTRACTION_PATTERN = /(?:n't|'(?:d|ll|m|re|ve))$/i;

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
  if (step === "glossary" || step === "figures") {
    await env.DB.prepare(
      "UPDATE jobs SET status='failed',error_message=?,updated_at=CURRENT_TIMESTAMP WHERE id=?"
    )
      .bind(message.slice(0, 500), id)
      .run();
    return;
  }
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
    let visualSourceTitleZh = "";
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
    } else if (page.position === 0 && page.r2_key) {
      const object = await getObject(env, page.r2_key);
      if (!object) throw new Error("首页文件不存在");
      const titleOcr = await recognizeSourceChineseTitle(env, object.body, page.mime_type);
      visualSourceTitleZh = cleanSourceChineseTitle(titleOcr.titleZh);
      await recordUsage(
        env,
        message.ownerEmail,
        message.articleId,
        "text",
        titleOcr.inputTokens + titleOcr.outputTokens * 4,
        `ocr-title:${message.articleId}:${page.id}`,
        titleOcr.inputTokens,
        titleOcr.outputTokens
      );
    }
    if (!pageText) throw new Error(`第 ${page.position + 1} 页没有可识别的文字`);
    const prompt = `Clean and reconstruct the English magazine page below. Remove headers, footers, page numbers, vocabulary lists and captions unrelated to the article. Repair line-break hyphenation and preserve paragraph order. When LEFT/RIGHT column labels exist, use the English column as the source article and do not mix the Chinese translation into it. Return the likely English article title only on the first page and body paragraphs. For sourceTitleZh, copy the Chinese article headline VERBATIM only when it is visibly present in PAGE TEXT (especially after [CHINESE HEADLINE] or as a prominent Chinese headline paired with the English title). Never translate, paraphrase or invent sourceTitleZh; return an empty string when the source has no Chinese headline.\n\nPAGE TEXT:\n${pageText}`;
    const result = await structuredResponse<{ title: string; sourceTitleZh: string; paragraphs: string[] }>(env, {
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
      sourceTitleZh: visualSourceTitleZh || cleanSourceChineseTitle(result.data.sourceTitleZh),
      paragraphs: cleanParagraphs(result.data.paragraphs)
    };
  };

  const processedPages: Array<{ title: string; sourceTitleZh: string; paragraphs: string[] }> = [];
  for (let index = 0; index < pages.results.length; index += PAGE_PROCESSING_CONCURRENCY) {
    processedPages.push(
      ...(await Promise.all(
        pages.results.slice(index, index + PAGE_PROCESSING_CONCURRENCY).map(processPage)
      ))
    );
  }
  const title = processedPages.find((page) => page.title)?.title || "";
  const sourceTitleZh = processedPages.find((page) => page.sourceTitleZh)?.sourceTitleZh || "";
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
      `UPDATE articles
       SET title=CASE WHEN title='未命名外刊' THEN ? ELSE title END,
           title_zh=CASE WHEN ? <> '' THEN ? ELSE title_zh END,
           status='queued',error_message=NULL,updated_at=CURRENT_TIMESTAMP
       WHERE id=?`
    ).bind(title || "未命名外刊", sourceTitleZh, sourceTitleZh, message.articleId),
    env.DB.prepare(
      "INSERT OR IGNORE INTO jobs(id,article_id,step,item_id,status) VALUES (?,?, 'translate','', 'queued')"
    ).bind(`${message.articleId}:translate:`, message.articleId),
    env.DB.prepare(
      "INSERT OR IGNORE INTO jobs(id,article_id,step,item_id,status) VALUES (?,?, 'figures','', 'queued')"
    ).bind(`${message.articleId}:figures:`, message.articleId)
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
  try {
    await env.PROCESSING_QUEUE.send({
      step: "figures",
      articleId: message.articleId,
      ownerEmail: message.ownerEmail
    });
  } catch (error) {
    console.error("Failed to enqueue article figures", error);
  }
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
  let sentenceCount = 0;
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
      sentenceCount += 1;
    });
  }
  statements.push(
    env.DB.prepare(
      "UPDATE articles SET status='voicing',error_message=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?"
    ).bind(message.articleId)
  );
  statements.push(
    env.DB.prepare(
      "INSERT OR IGNORE INTO jobs(id,article_id,step,item_id,status) VALUES (?,?, 'voice','', 'queued')"
    ).bind(`${message.articleId}:voice:`, message.articleId)
  );
  statements.push(
    env.DB.prepare(
      "INSERT OR IGNORE INTO jobs(id,article_id,step,item_id,status) VALUES (?,?, 'glossary','', 'queued')"
    ).bind(`${message.articleId}:glossary:`, message.articleId)
  );
  await env.DB.batch(statements);
  if (sentenceCount) {
    await env.PROCESSING_QUEUE.sendBatch([
      {
        body: {
          step: "glossary",
          articleId: message.articleId,
          ownerEmail: message.ownerEmail
        }
      },
      {
        body: {
          step: "voice",
          articleId: message.articleId,
          ownerEmail: message.ownerEmail
        }
      }
    ]);
  } else {
    await env.DB.prepare("UPDATE articles SET status='ready' WHERE id=?")
      .bind(message.articleId)
      .run();
    await releaseReservation(env, message.ownerEmail, message.articleId);
  }
}

export function lookupCandidates(textValue: string) {
  const matches = [...textValue.matchAll(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)];
  return [...new Set(matches.flatMap((match, index) => {
    const original = match[0];
    const word = original.toLowerCase().replace("’", "'");
    const looksLikeProperName = index > 0 && /^[A-Z]/.test(original);
    if (
      word.length < 4 ||
      COMMON_LOOKUP_WORDS.has(word) ||
      CONTRACTION_PATTERN.test(word) ||
      looksLikeProperName
    ) return [];
    return [word];
  }))];
}

type GlossarySentence = {
  id: string;
  sourceText: string;
  translationZh: string | null;
};

type CandidateOccurrence = {
  sentenceId: string;
  sentence: string;
  translation: string;
  word: string;
};

type CandidateGroup = {
  word: string;
  contexts: string[];
  occurrences: CandidateOccurrence[];
};

type ExpandedGlossaryEntry = {
  sentenceId: string;
  word: string;
  lemma: string;
  ipa: string;
  partOfSpeech: string;
  formLabel: string;
  definitionsZh: string[];
};

export function groupGlossaryCandidates(rows: GlossarySentence[]) {
  const grouped = new Map<string, CandidateGroup>();
  for (const row of rows) {
    for (const word of lookupCandidates(row.sourceText)) {
      const occurrence = {
        sentenceId: row.id,
        sentence: row.sourceText,
        translation: row.translationZh || "",
        word
      };
      const existing = grouped.get(word);
      if (existing) {
        existing.occurrences.push(occurrence);
        if (existing.contexts.length < 2 && !existing.contexts.includes(row.sourceText)) {
          existing.contexts.push(row.sourceText);
        }
      } else {
        grouped.set(word, { word, contexts: [row.sourceText], occurrences: [occurrence] });
      }
    }
  }
  return grouped;
}

export function acceptSelectedWords(
  candidates: Map<string, CandidateGroup>,
  proposedWords: string[],
  limit = GLOSSARY_WORD_LIMIT
) {
  const accepted: string[] = [];
  const seen = new Set<string>();
  for (const proposed of proposedWords) {
    const word = proposed.toLowerCase().replace("’", "'").replace(/[^a-z'-]/g, "");
    if (!word || seen.has(word) || !candidates.has(word)) continue;
    seen.add(word);
    accepted.push(word);
    if (accepted.length === limit) break;
  }
  return accepted;
}

async function runWithConcurrency<T>(
  values: T[],
  concurrency: number,
  worker: (value: T) => Promise<void>
) {
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, async () => {
      while (cursor < values.length) {
        const value = values[cursor++];
        await worker(value);
      }
    })
  );
}

async function glossary(env: Env, message: QueueMessage) {
  const rows = await env.DB.prepare(
    `SELECT s.id,s.source_text AS sourceText,p.translation_zh AS translationZh
     FROM sentences s JOIN paragraphs p ON p.id=s.paragraph_id
     WHERE s.article_id=? ORDER BY p.position,s.position`
  )
    .bind(message.articleId)
    .all<{ id: string; sourceText: string; translationZh: string | null }>();
  const candidates = groupGlossaryCandidates(rows.results);
  if (!candidates.size) return;

  const selectionResult = await structuredResponse<{ words: string[] }>(env, {
    prompt:
      "Select the English words that a Chinese learner who has mastered the core CET-6 vocabulary is " +
      "still likely to look up while reading this magazine article. Include beyond-CET6, academic, " +
      "low-frequency, idiomatic, context-opaque, or easily misunderstood words. Also include familiar CET-6 " +
      "words when this sentence uses a less familiar sense, or when an inflected form is difficult to recognize. " +
      "Exclude function words, contractions, obvious names or places, and basic words whose meaning is immediately " +
      "clear in context. Aim for 60 to 100 words when the article contains enough useful candidates, with an absolute " +
      "maximum of 120. Do not pad a simple article with obvious words. Order the result from most useful to prewarm. " +
      "Copy each word exactly from the supplied candidate list and do not invent words.\n\n" +
      JSON.stringify([...candidates.values()].map(({ word, contexts }) => ({ word, contexts }))),
    schemaName: "cet6_glossary_selection",
    schema: glossarySelectionSchema,
    model: "qwen3.5-flash",
    maxTokens: 1200
  });
  const selectedWords = acceptSelectedWords(candidates, selectionResult.data.words);
  if (!selectedWords.length) throw new Error("Glossary selection returned no valid words");
  await recordUsage(
    env,
    message.ownerEmail,
    message.articleId,
    "lookup",
    selectionResult.inputTokens + selectionResult.outputTokens * 6,
    `glossary-v5:${message.articleId}:selection`,
    selectionResult.inputTokens,
    selectionResult.outputTokens
  );

  const existing = await env.DB.prepare(
    `SELECT cache_key AS cacheKey,part_of_speech AS partOfSpeech,
      definitions_zh_json AS definitionsZhJson
     FROM lookup_cache WHERE owner_email=?`
  )
    .bind(message.ownerEmail)
    .all<{ cacheKey: string; partOfSpeech: string | null; definitionsZhJson: string | null }>();
  const expandedKeys = new Set(
    existing.results
      .filter((row) => row.partOfSpeech && row.definitionsZhJson)
      .map((row) => row.cacheKey)
  );
  const occurrences = selectedWords.flatMap((word) => candidates.get(word)!.occurrences)
    .filter((item) => !expandedKeys.has(`${item.word}:${item.sentence.toLowerCase()}`));
  const batches: CandidateOccurrence[][] = [];
  for (let index = 0; index < occurrences.length; index += GLOSSARY_BATCH_SIZE) {
    batches.push(occurrences.slice(index, index + GLOSSARY_BATCH_SIZE));
  }
  const generatedEntries: ExpandedGlossaryEntry[] = [];
  for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
    const batch = batches[batchIndex];
    const result = await structuredResponse<{ entries: ExpandedGlossaryEntry[] }>(env, {
      prompt:
        "Create a complete bilingual learner's-dictionary analysis for every supplied word occurrence. " +
        "Preserve sentenceId and word exactly. Return the dictionary lemma, IPA for the selected surface " +
        "form enclosed in slashes, its part of speech in this sentence, and one to four distinct concise " +
        "Simplified Chinese common meanings. Put the contextual meaning first. formLabel must be empty for " +
        "an independent headword; for an inflected form use concise English such as 'past tense and past " +
        "participle of ground'. Return exactly one entry for every supplied occurrence.\n\n" +
        JSON.stringify(batch),
      schemaName: "article_dictionary_prewarm",
      schema: glossarySchema,
      model: "qwen3.5-flash",
      maxTokens: 5000
    });
    const occurrenceByKey = new Map(batch.map((item) => [`${item.sentenceId}:${item.word}`, item]));
    const acceptedKeys = new Set<string>();
    const inserts = result.data.entries.flatMap((entry) => {
      const word = entry.word.toLowerCase().replace("’", "'").replace(/[^a-z'-]/g, "");
      const item = occurrenceByKey.get(`${entry.sentenceId}:${word}`);
      if (!item) return [];
      const definitionsZh = entry.definitionsZh.map((value) => value.trim()).filter(Boolean).slice(0, 4);
      if (!entry.partOfSpeech?.trim() || !definitionsZh.length) return [];
      const cacheKey = `${word}:${item.sentence.toLowerCase()}`;
      if (acceptedKeys.has(cacheKey)) return [];
      acceptedKeys.add(cacheKey);
      const normalizedEntry = {
        ...entry,
        word,
        lemma: entry.lemma.trim().toLowerCase() || word,
        ipa: entry.ipa.trim(),
        partOfSpeech: entry.partOfSpeech.trim().toLowerCase(),
        formLabel: entry.formLabel.trim(),
        definitionsZh
      };
      generatedEntries.push(normalizedEntry);
      return [
        env.DB.prepare(
          `INSERT INTO lookup_cache(
             id,owner_email,cache_key,surface,lemma,ipa,meaning_zh,sentence,
             part_of_speech,form_label,definitions_zh_json
           ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(owner_email,cache_key) DO UPDATE SET
             surface=excluded.surface,lemma=excluded.lemma,ipa=excluded.ipa,
             meaning_zh=excluded.meaning_zh,part_of_speech=excluded.part_of_speech,
             form_label=excluded.form_label,definitions_zh_json=excluded.definitions_zh_json
           WHERE lookup_cache.part_of_speech IS NULL OR lookup_cache.definitions_zh_json IS NULL`
        ).bind(
          crypto.randomUUID(),
          message.ownerEmail,
          cacheKey,
          word,
          normalizedEntry.lemma,
          normalizedEntry.ipa,
          definitionsZh[0],
          item.sentence,
          normalizedEntry.partOfSpeech,
          normalizedEntry.formLabel || null,
          JSON.stringify(definitionsZh)
        )
      ];
    });
    const expectedCount = batch.length;
    if (acceptedKeys.size !== expectedCount) {
      throw new Error(`Glossary response incomplete: expected ${expectedCount}, received ${acceptedKeys.size}`);
    }
    if (inserts.length) await env.DB.batch(inserts);
    await recordUsage(
      env,
      message.ownerEmail,
      message.articleId,
      "lookup",
      result.inputTokens + result.outputTokens * 6,
      `glossary-v5:${message.articleId}:definitions:${batchIndex}`,
      result.inputTokens,
      result.outputTokens
    );
  }

  const settings = await env.DB.prepare("SELECT accent FROM settings WHERE owner_email=?")
    .bind(message.ownerEmail)
    .first<{ accent: "en-US" | "en-GB" }>();
  const accent = settings?.accent || "en-US";
  const analysisByWord = new Map<string, ExpandedGlossaryEntry[]>();
  for (const entry of generatedEntries) {
    const values = analysisByWord.get(entry.word) || [];
    values.push(entry);
    analysisByWord.set(entry.word, values);
  }
  await runWithConcurrency(selectedWords, DICTIONARY_PREWARM_CONCURRENCY, async (word) => {
    const surfaceDictionary = await loadDictionaryBundle(env, word, accent);
    const analyses = analysisByWord.get(word) || [];
    const needsLemma = analyses.find((entry) => {
      const normalizedPart = entry.partOfSpeech.split(/\s+/)[0];
      return entry.lemma !== word && !surfaceDictionary.definitions.some((definition) =>
        definition.partOfSpeech.toLowerCase().includes(normalizedPart)
      );
    });
    if (needsLemma) await loadDictionaryBundle(env, needsLemma.lemma, accent);
  });
}

async function voiceSentence(env: Env, message: QueueMessage) {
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
}

async function voiceArticleLegacy(env: Env, message: QueueMessage, sentenceIds: string[]) {
  for (const sentenceId of sentenceIds) {
    await voiceSentence(env, { ...message, sentenceId });
  }
  return buildArticleAudioTrack(env, message.articleId, message.ownerEmail);
}

async function voiceArticle(env: Env, message: QueueMessage) {
  const rows = await env.DB.prepare(
    `SELECT s.id,s.source_text AS sourceText,s.audio_r2_key AS audioKey,s.voice_revision AS voiceRevision,
      p.position AS paragraphPosition,s.position AS sentencePosition,a.audio_track_key AS oldTrackKey,
      st.accent
     FROM sentences s JOIN paragraphs p ON p.id=s.paragraph_id
     JOIN articles a ON a.id=s.article_id JOIN settings st ON st.owner_email=a.owner_email
     WHERE s.article_id=? ORDER BY p.position,s.position`
  )
    .bind(message.articleId)
    .all<{
      id: string;
      sourceText: string;
      audioKey: string | null;
      voiceRevision: number;
      paragraphPosition: number;
      sentencePosition: number;
      oldTrackKey: string | null;
      accent: "en-US" | "en-GB";
    }>();
  if (!rows.results.length) throw new Error("文章没有可配音的句子");
  const revision = Math.max(...rows.results.map((row) => Number(row.voiceRevision || 0)));
  const oldTrackKey = rows.results[0].oldTrackKey;
  const oldSentenceKeys = rows.results
    .map((row) => row.audioKey)
    .filter((key): key is string => Boolean(key));

  let newTrackKey: string;
  if (rows.results[0].accent === "en-GB") {
    newTrackKey = await voiceArticleLegacy(
      env,
      message,
      rows.results.map((row) => row.id)
    );
  } else {
    const narration = await createArticleNarration(
      env,
      message.articleId,
      message.ownerEmail,
      revision,
      rows.results as NarrationSentence[]
    );
    for (let index = 0; index < narration.timings.length; index += 40) {
      await env.DB.batch(
        narration.timings.slice(index, index + 40).map((timing) =>
          env.DB.prepare(
            `UPDATE sentences SET audio_r2_key=NULL,audio_status='ready',audio_start_ms=?,
             audio_end_ms=?,duration_ms=? WHERE id=?`
          ).bind(timing.startMs, timing.endMs, timing.durationMs, timing.id)
        )
      );
    }
    newTrackKey = narration.key;
    await recordUsage(
      env,
      message.ownerEmail,
      message.articleId,
      "speech",
      narration.characters * 12,
      `voice-article:${message.articleId}:${revision}`,
      narration.characters
    );
  }

  await env.DB.prepare(
    `UPDATE articles SET audio_track_key=?,status='ready',error_message=NULL,
     updated_at=CURRENT_TIMESTAMP WHERE id=?`
  )
    .bind(newTrackKey, message.articleId)
    .run();
  await releaseReservation(env, message.ownerEmail, message.articleId);
  const obsoleteKeys = [oldTrackKey, ...oldSentenceKeys].filter(
    (key): key is string => Boolean(key && key !== newTrackKey)
  );
  try {
    await deleteObjects(env, [...new Set(obsoleteKeys)]);
  } catch (error) {
    console.error("Failed to clean obsolete narration objects", error);
  }
}

async function voice(env: Env, message: QueueMessage) {
  if (message.sentenceId) return voiceSentence(env, message);
  return voiceArticle(env, message);
}

async function processMessage(env: Env, message: QueueMessage) {
  const job = await claimJob(env, message);
  if (!job.claimed) return;
  try {
    if (message.step === "extract") await extract(env, message);
    if (message.step === "translate") await translate(env, message);
    if (message.step === "glossary") await glossary(env, message);
    if (message.step === "figures") await refreshArticleFigures(env, message.articleId, message.ownerEmail);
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
