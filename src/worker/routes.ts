import { Hono } from "hono";
import { z } from "zod";
import type {
  ArticleDetail,
  ArticleFigure,
  ArticleSummary,
  DiscoveryResponse,
  DiscoveryTopic,
  DictionaryDefinitionGroup,
  Paragraph,
  PronunciationResult,
  Settings
} from "../shared/types";
import { DISCOVERY_TOPICS } from "../shared/types";
import type { AppBindings } from "./auth";
import { authenticate } from "./auth";
import { currentSpend, estimateArticleMicroUsd, recordUsage, reserveBudget, shanghaiDate } from "./budget";
import { structuredResponse } from "./ai";
import { selectDictionaryDefinitions, selectDictionaryPronunciation } from "./dictionary";
import { loadDictionaryBundle, parsedArray } from "./dictionaryCache";
import { synthesizeYoudaoPronunciation } from "./youdaoTts";
import { computeStreak } from "./stats";
import { deleteObjects, getObject, getObjectRange, putObject } from "./objectStore";
import { extractDiscoveryArticle, queueFigureBackfill, syncDiscovery } from "./discovery";

export const api = new Hono<AppBindings>();
api.use("*", authenticate);

const articleSelect = `
  SELECT a.id,a.title,a.title_zh AS titleZh,a.source,a.published_at AS publishedAt,a.status,a.page_count AS pageCount,
    COALESCE(r.progress,0) AS progress,a.completed_at AS completedAt,a.created_at AS createdAt,
    a.error_message AS errorMessage
  FROM articles a
  LEFT JOIN reading_progress r ON r.article_id=a.id AND r.owner_email=a.owner_email
`;

function jsonError(c: any, error: unknown, status = 400) {
  return c.json({ error: error instanceof Error ? error.message : String(error) }, status);
}

async function ownedArticle(env: AppBindings["Bindings"], email: string, id: string) {
  return env.DB.prepare("SELECT * FROM articles WHERE id=? AND owner_email=?")
    .bind(id, email)
    .first<Record<string, any>>();
}

async function getArticleDetail(
  env: AppBindings["Bindings"],
  email: string,
  id: string
): Promise<ArticleDetail | null> {
  const article = await env.DB.prepare(
    `${articleSelect} WHERE a.id=? AND a.owner_email=?`
  )
    .bind(id, email)
    .first<ArticleSummary>();
  if (!article) return null;
  const metadata = await env.DB.prepare(
    `SELECT original_filename AS originalFilename,audio_track_key AS audioTrackKey,
       source_url AS sourceUrl,source_author AS sourceAuthor,source_license AS sourceLicense
     FROM articles WHERE id=?`
  )
    .bind(id)
    .first<{
      originalFilename: string | null;
      audioTrackKey: string | null;
      sourceUrl: string | null;
      sourceAuthor: string | null;
      sourceLicense: string | null;
    }>();
  const paragraphs = await env.DB.prepare(
    "SELECT id,position,source_text AS sourceText,translation_zh AS translationZh FROM paragraphs WHERE article_id=? ORDER BY position"
  )
    .bind(id)
    .all<Omit<Paragraph, "sentences">>();
  const sentences = await env.DB.prepare(
    `SELECT id,paragraph_id AS paragraphId,position,source_text AS sourceText,
      CASE WHEN audio_status='ready' THEN 1 ELSE 0 END AS audioReady,duration_ms AS durationMs,
      audio_start_ms AS audioStartMs,audio_end_ms AS audioEndMs
     FROM sentences WHERE article_id=? ORDER BY rowid`
  )
    .bind(id)
    .all<any>();
  const highlightedWords = await env.DB.prepare(
    `SELECT LOWER(surface) AS surface,LOWER(sentence) AS sentenceKey
     FROM lookup_cache WHERE owner_email=? AND part_of_speech IS NOT NULL
       AND definitions_zh_json IS NOT NULL`
  )
    .bind(email)
    .all<{ sentenceKey: string; surface: string }>();
  const figures = await env.DB.prepare(
    `SELECT id,position,after_paragraph_position AS afterParagraphPosition,
       alt_text AS altText,caption,source_url AS sourceUrl,width,height,
       CASE WHEN status='ready' AND object_key IS NOT NULL THEN 1 ELSE 0 END AS available
     FROM article_figures WHERE article_id=? ORDER BY position`
  )
    .bind(id)
    .all<Omit<ArticleFigure, "available"> & { available: number }>();
  const highlightedBySentence = new Map<string, Set<string>>();
  for (const row of highlightedWords.results) {
    const words = highlightedBySentence.get(row.sentenceKey) || new Set<string>();
    words.add(row.surface);
    highlightedBySentence.set(row.sentenceKey, words);
  }
  return {
    ...article,
    originalFilename: metadata?.originalFilename || null,
    sourceUrl: metadata?.sourceUrl || null,
    sourceAuthor: metadata?.sourceAuthor || null,
    sourceLicense: metadata?.sourceLicense || null,
    audioTrackReady: Boolean(metadata?.audioTrackKey),
    audioRevision: metadata?.audioTrackKey?.split("/").pop() || null,
    figures: figures.results.map((figure) => ({ ...figure, available: Boolean(figure.available) })),
    paragraphs: paragraphs.results.map((paragraph) => ({
      ...paragraph,
      sentences: sentences.results
        .filter((sentence) => sentence.paragraphId === paragraph.id)
        .map((sentence) => ({
          ...sentence,
          highlightedWords: [
            ...(highlightedBySentence.get(sentence.sourceText.toLowerCase()) || [])
          ],
          audioReady: Boolean(sentence.audioReady)
        }))
    }))
  };
}

api.get("/dashboard", async (c) => {
  const email = c.get("userEmail");
  const today = shanghaiDate();
  const recent = await c.env.DB.prepare(
    `${articleSelect} WHERE a.owner_email=? ORDER BY a.created_at DESC LIMIT 8`
  )
    .bind(email)
    .all<ArticleSummary>();
  const checkins = await c.env.DB.prepare(
    "SELECT checkin_date AS date FROM checkins WHERE owner_email=? ORDER BY checkin_date DESC LIMIT 400"
  )
    .bind(email)
    .all<{ date: string }>();
  const dates = new Set(checkins.results.map((row) => row.date));
  const baseline = await c.env.DB.prepare(
    `SELECT baseline_date AS date,baseline_count AS count
     FROM checkin_streak_baselines WHERE owner_email=?`
  )
    .bind(email)
    .first<{ date: string; count: number }>();
  const streak = computeStreak(dates, today, baseline);
  const vocab = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM vocabulary WHERE owner_email=? AND mastered=0"
  )
    .bind(email)
    .first<{ count: number }>();
  const activeArticle =
    recent.results.find(
      (article) => (article.status === "ready" || article.status === "voicing") && !article.completedAt
    ) || null;
  return c.json({
    today,
    streak,
    checkedInToday: dates.has(today),
    monthCheckins: [...dates],
    recentArticles: recent.results,
    activeArticle,
    vocabularyCount: Number(vocab?.count || 0)
  });
});

api.get("/articles", async (c) => {
  const email = c.get("userEmail");
  const search = `%${c.req.query("q") || ""}%`;
  const status = c.req.query("status") || "";
  const result = await c.env.DB.prepare(
    `${articleSelect}
     WHERE a.owner_email=? AND (a.title LIKE ? OR COALESCE(a.source,'') LIKE ?)
       AND (?='' OR a.status=?)
     ORDER BY a.created_at DESC`
  )
    .bind(email, search, search, status, status)
    .all<ArticleSummary>();
  return c.json(result.results);
});

const discoveryTopics = new Set<DiscoveryTopic>(DISCOVERY_TOPICS);

function discoveryCursor(value: string | undefined) {
  if (!value) return 0;
  try {
    const offset = Number(atob(value));
    return Number.isInteger(offset) && offset >= 0 && offset <= 5_000 ? offset : 0;
  } catch {
    return 0;
  }
}

async function queryHash(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function normalizedDiscoveryQuery(
  env: AppBindings["Bindings"],
  email: string,
  rawQuery: string
) {
  const query = rawQuery.trim().slice(0, 120);
  if (!query || !/[\u3400-\u9fff]/.test(query)) return query;
  const key = await queryHash(query.toLowerCase());
  const cached = await env.DB.prepare(
    "SELECT english_query AS englishQuery FROM discovery_query_cache WHERE query_key=? AND expires_at>CURRENT_TIMESTAMP"
  ).bind(key).first<{ englishQuery: string }>();
  if (cached?.englishQuery) return cached.englishQuery;
  try {
    const result = await structuredResponse<{ keywords: string[] }>(env, {
      prompt:
        "Convert this Chinese news-search request into 3 to 8 concise English search keywords. Keep named entities. Return only the keywords array. QUERY: " + query,
      schemaName: "discovery_search_keywords",
      schema: {
        type: "object",
        properties: {
          keywords: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 8 }
        },
        required: ["keywords"],
        additionalProperties: false
      },
      model: "qwen3.5-flash",
      maxTokens: 120
    });
    const english = result.data.keywords
      .map((value) => value.replace(/[^A-Za-z0-9' -]/g, " ").trim())
      .filter(Boolean)
      .slice(0, 8)
      .join(" ");
    if (!english) return query;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO discovery_query_cache(query_key,original_query,english_query,expires_at)
         VALUES (?,?,?,datetime('now','+30 days'))
         ON CONFLICT(query_key) DO UPDATE SET english_query=excluded.english_query,
           expires_at=excluded.expires_at,created_at=CURRENT_TIMESTAMP`
      ).bind(key, query, english),
      env.DB.prepare(
        `INSERT OR IGNORE INTO usage_ledger(
           id,owner_email,article_id,kind,amount_micro_usd,input_units,output_units,idempotency_key
         ) VALUES (?,?,NULL,'text',?,?,?,?)`
      ).bind(
        crypto.randomUUID(), email,
        result.inputTokens + result.outputTokens * 6,
        result.inputTokens, result.outputTokens, `discovery-query:${email}:${key}`
      )
    ]);
    return english;
  } catch {
    return query;
  }
}

function ftsExpression(query: string) {
  const tokens = query.match(/[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)*/g)?.slice(0, 12) || [];
  return tokens.map((token) => `"${token.replace(/"/g, "")}"*`).join(" OR ");
}

type DiscoveryRow = {
  id: string;
  title: string;
  summary: string;
  author: string | null;
  sourceName: string;
  publishedAt: string;
  topics: string;
  sourceUrl: string;
  licenseLabel: string;
  importedArticleId: string | null;
};

api.get("/discovery", async (c) => {
  const email = c.get("userEmail");
  const rawQuery = (c.req.query("q") || "").trim().slice(0, 120);
  const topicValue = c.req.query("topic") || "";
  const topic = discoveryTopics.has(topicValue as DiscoveryTopic) ? topicValue : "";
  const offset = discoveryCursor(c.req.query("cursor"));
  const normalizedQuery = await normalizedDiscoveryQuery(c.env, email, rawQuery);
  const expression = ftsExpression(normalizedQuery);
  const topicPattern = topic ? `%,${topic},%` : "";
  let rows: DiscoveryRow[];
  if (expression) {
    const result = await c.env.DB.prepare(
      `SELECT d.id,d.title,d.summary,d.author,d.source_name AS sourceName,
         d.published_at AS publishedAt,d.topics,d.canonical_url AS sourceUrl,
         d.license_label AS licenseLabel,a.id AS importedArticleId
       FROM discovery_items_fts
       JOIN discovery_items d ON d.rowid=discovery_items_fts.rowid
       LEFT JOIN articles a ON a.discovery_item_id=d.id AND a.owner_email=?
       WHERE discovery_items_fts MATCH ?
         AND (',' || d.topics || ',') NOT LIKE '%,business,%'
         AND (?='' OR (',' || d.topics || ',') LIKE ?)
       ORDER BY bm25(discovery_items_fts),d.published_at DESC
       LIMIT 21 OFFSET ?`
    ).bind(email, expression, topic, topicPattern, offset).all<DiscoveryRow>();
    rows = result.results;
  } else if (rawQuery) {
    rows = [];
  } else {
    const result = await c.env.DB.prepare(
      `SELECT d.id,d.title,d.summary,d.author,d.source_name AS sourceName,
         d.published_at AS publishedAt,d.topics,d.canonical_url AS sourceUrl,
         d.license_label AS licenseLabel,a.id AS importedArticleId
       FROM discovery_items d
       LEFT JOIN articles a ON a.discovery_item_id=d.id AND a.owner_email=?
       WHERE (',' || d.topics || ',') NOT LIKE '%,business,%'
         AND (?='' OR (',' || d.topics || ',') LIKE ?)
       ORDER BY (a.id IS NULL) DESC,d.published_at DESC
       LIMIT 80 OFFSET ?`
    ).bind(email, topic, topicPattern, offset).all<DiscoveryRow>();
    const buckets = new Map<string, DiscoveryRow[]>();
    for (const row of result.results) {
      const bucket = buckets.get(row.sourceName) || [];
      bucket.push(row);
      buckets.set(row.sourceName, bucket);
    }
    rows = [];
    while (rows.length < 21 && [...buckets.values()].some((bucket) => bucket.length)) {
      for (const bucket of buckets.values()) {
        const next = bucket.shift();
        if (next) rows.push(next);
        if (rows.length === 21) break;
      }
    }
  }
  const hasMore = rows.length > 20;
  const payload: DiscoveryResponse = {
    items: rows.slice(0, 20).map((row) => ({
      ...row,
      topics: row.topics.split(",").filter((value) => discoveryTopics.has(value as DiscoveryTopic)) as DiscoveryTopic[]
    })),
    nextCursor: hasMore ? btoa(String(offset + 20)) : null,
    normalizedQuery: rawQuery && normalizedQuery !== rawQuery ? normalizedQuery : null
  };
  return c.json(payload);
});

api.post("/discovery/sync", async (c) => {
  const results = await syncDiscovery(c.env);
  const figureBackfillQueued = await queueFigureBackfill(c.env);
  return c.json({
    results,
    failed: results.filter((item) => item.error).length,
    figureBackfillQueued
  });
});

api.post("/discovery/:id/import", async (c) => {
  const email = c.get("userEmail");
  const item = await c.env.DB.prepare(
    `SELECT id,source_key AS sourceKey,canonical_url AS sourceUrl,title,author,
       published_at AS publishedAt,source_name AS sourceName,license_label AS licenseLabel
     FROM discovery_items WHERE id=?`
  ).bind(c.req.param("id")).first<{
    id: string;
    sourceKey: string;
    sourceUrl: string;
    title: string;
    author: string | null;
    publishedAt: string;
    sourceName: string;
    licenseLabel: string;
  }>();
  if (!item) return c.json({ error: "推荐文章已过期，请刷新后重试" }, 404);
  const existing = await c.env.DB.prepare(
    "SELECT id FROM articles WHERE owner_email=? AND discovery_item_id=?"
  ).bind(email, item.id).first<{ id: string }>();
  if (existing) return c.json({ id: existing.id, existing: true });
  try {
    const extracted = await extractDiscoveryArticle(item.sourceKey, item.sourceUrl);
    const articleId = crypto.randomUUID();
    const pageId = crypto.randomUUID();
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO articles(
           id,owner_email,title,source,published_at,status,page_count,origin_type,
           source_url,source_author,source_license,discovery_item_id
         ) VALUES (?,?,?,?,?,'extracting',1,'web',?,?,?,?)`
      ).bind(
        articleId, email, item.title, item.sourceName, item.publishedAt,
        item.sourceUrl, item.author, item.licenseLabel, item.id
      ),
      c.env.DB.prepare(
        `INSERT INTO pages(id,article_id,position,mime_type,extracted_text,rotation)
         VALUES (?,?,0,'text/html',?,0)`
      ).bind(pageId, articleId, extracted.text),
      c.env.DB.prepare(
        "INSERT INTO jobs(id,article_id,step,item_id,status) VALUES (?,?, 'extract','', 'queued')"
      ).bind(`${articleId}:extract:`, articleId)
    ]);
    try {
      await c.env.PROCESSING_QUEUE.send({ step: "extract", articleId, ownerEmail: email });
    } catch (error) {
      await c.env.DB.prepare("DELETE FROM articles WHERE id=?").bind(articleId).run();
      throw error;
    }
    return c.json({ id: articleId, existing: false }, 201);
  } catch (error) {
    return jsonError(c, error, 422);
  }
});

api.get("/articles/:id", async (c) => {
  const article = await getArticleDetail(c.env, c.get("userEmail"), c.req.param("id"));
  return article ? c.json(article) : c.json({ error: "文章不存在" }, 404);
});

const importSchema = z.object({
  title: z.string().trim().max(200).default("未命名外刊"),
  source: z.string().trim().max(200).optional(),
  publishedAt: z.string().max(20).optional(),
  originalFilename: z.string().max(255),
  size: z.number().int().positive().max(25 * 1024 * 1024)
});

api.post("/imports", async (c) => {
  try {
    const input = importSchema.parse(await c.req.json());
    const id = crypto.randomUUID();
    await c.env.DB.prepare(
      `INSERT INTO articles(id,owner_email,title,source,published_at,original_filename)
       VALUES (?,?,?,?,?,?)`
    )
      .bind(
        id,
        c.get("userEmail"),
        input.title || "未命名外刊",
        input.source || null,
        input.publishedAt || null,
        input.originalFilename
      )
      .run();
    return c.json({ id }, 201);
  } catch (error) {
    return jsonError(c, error);
  }
});

api.put("/imports/:id/source", async (c) => {
  const email = c.get("userEmail");
  const article = await ownedArticle(c.env, email, c.req.param("id"));
  if (!article) return c.json({ error: "文章不存在" }, 404);
  const length = Number(c.req.header("content-length") || 0);
  if (length > 25 * 1024 * 1024) return c.json({ error: "文件不能超过 25 MiB" }, 413);
  const key = `source/${email}/${article.id}/${encodeURIComponent(article.original_filename)}`;
  const bytes = await c.req.arrayBuffer();
  if (bytes.byteLength > 25 * 1024 * 1024) return c.json({ error: "文件不能超过 25 MiB" }, 413);
  await putObject(
    c.env,
    key,
    bytes,
    c.req.header("content-type") || "application/octet-stream"
  );
  await c.env.DB.prepare("UPDATE articles SET original_r2_key=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
    .bind(key, article.id)
    .run();
  return c.json({ ok: true });
});

api.post("/imports/:id/pages", async (c) => {
  const email = c.get("userEmail");
  const article = await ownedArticle(c.env, email, c.req.param("id"));
  if (!article) return c.json({ error: "文章不存在" }, 404);
  try {
    const form = await c.req.formData();
    const position = Number(form.get("position"));
    const rotation = Number(form.get("rotation") || 0);
    const extractedText = String(form.get("extractedText") || "").trim();
    const file = form.get("file");
    if (!Number.isInteger(position) || position < 0 || position > 29) {
      throw new Error("页码无效");
    }
    const count = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM pages WHERE article_id=?")
      .bind(article.id)
      .first<{ count: number }>();
    if (Number(count?.count || 0) >= 30) throw new Error("一篇文章最多 30 页");
    const id = crypto.randomUUID();
    let r2Key: string | null = null;
    let mimeType = "text/plain";
    if (file instanceof File && file.size) {
      if (file.size > 10 * 1024 * 1024) throw new Error("单张图片不能超过 10 MiB");
      mimeType = file.type || "image/jpeg";
      r2Key = `pages/${email}/${article.id}/${id}`;
      await putObject(c.env, r2Key, await file.arrayBuffer(), mimeType);
    }
    if (!extractedText && !r2Key) throw new Error("页面必须包含文字或图片");
    await c.env.DB.prepare(
      "INSERT INTO pages(id,article_id,position,mime_type,extracted_text,r2_key,rotation) VALUES (?,?,?,?,?,?,?)"
    )
      .bind(id, article.id, position, mimeType, extractedText || null, r2Key, rotation)
      .run();
    return c.json({ id }, 201);
  } catch (error) {
    return jsonError(c, error);
  }
});

api.post("/imports/:id/submit", async (c) => {
  const email = c.get("userEmail");
  const article = await ownedArticle(c.env, email, c.req.param("id"));
  if (!article) return c.json({ error: "文章不存在" }, 404);
  const pages = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM pages WHERE article_id=?")
    .bind(article.id)
    .first<{ count: number }>();
  const count = Number(pages?.count || 0);
  if (count < 1 || count > 30) return c.json({ error: "请上传 1–30 页内容" }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE articles SET page_count=?,status='extracting',error_message=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?"
    ).bind(count, article.id),
    c.env.DB.prepare(
      "INSERT OR IGNORE INTO jobs(id,article_id,step,item_id,status) VALUES (?,?, 'extract','', 'queued')"
    ).bind(`${article.id}:extract:`, article.id)
  ]);
  await c.env.PROCESSING_QUEUE.send({ step: "extract", articleId: article.id, ownerEmail: email });
  return c.json({ status: "extracting" });
});

api.put("/articles/:id/review", async (c) => {
  const email = c.get("userEmail");
  const article = await ownedArticle(c.env, email, c.req.param("id"));
  if (!article) return c.json({ error: "文章不存在" }, 404);
  try {
    const body = z
      .object({
        title: z.string().trim().min(1).max(200),
        source: z.string().trim().max(200).nullable().optional(),
        publishedAt: z.string().max(20).nullable().optional(),
        paragraphs: z.array(z.string().trim().min(1).max(20_000)).min(1).max(200)
      })
      .parse(await c.req.json());
    const statements: D1PreparedStatement[] = [
      c.env.DB.prepare("DELETE FROM paragraphs WHERE article_id=?").bind(article.id)
    ];
    body.paragraphs.forEach((text, position) => {
      statements.push(
        c.env.DB.prepare(
          "INSERT INTO paragraphs(id,article_id,position,source_text) VALUES (?,?,?,?)"
        ).bind(crypto.randomUUID(), article.id, position, text)
      );
    });
    statements.push(
      c.env.DB.prepare(
        "UPDATE articles SET title=?,source=?,published_at=?,status='needs_review',updated_at=CURRENT_TIMESTAMP WHERE id=?"
      ).bind(body.title, body.source || null, body.publishedAt || null, article.id)
    );
    await c.env.DB.batch(statements);
    return c.json({ ok: true });
  } catch (error) {
    return jsonError(c, error);
  }
});

api.post("/articles/:id/confirm", async (c) => {
  const email = c.get("userEmail");
  const article = await ownedArticle(c.env, email, c.req.param("id"));
  if (!article) return c.json({ error: "文章不存在" }, 404);
  if (article.status !== "needs_review" && article.status !== "failed") {
    return c.json({ error: "文章当前不能确认生成" }, 409);
  }
  const totals = await c.env.DB.prepare(
    "SELECT COALESCE(SUM(LENGTH(source_text)),0) AS chars FROM paragraphs WHERE article_id=?"
  )
    .bind(article.id)
    .first<{ chars: number }>();
  const estimate = estimateArticleMicroUsd(Number(totals?.chars || 0), Number(article.page_count));
  try {
    await reserveBudget(c.env, email, article.id, estimate);
    await c.env.DB.batch([
      c.env.DB.prepare(
        "UPDATE articles SET status='queued',error_message=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?"
      ).bind(article.id),
      c.env.DB.prepare(
        "INSERT OR IGNORE INTO jobs(id,article_id,step,item_id,status) VALUES (?,?, 'translate','', 'queued')"
      ).bind(`${article.id}:translate:`, article.id)
    ]);
    await c.env.PROCESSING_QUEUE.send({
      step: "translate",
      articleId: article.id,
      ownerEmail: email
    });
    return c.json({ status: "queued", estimatedMicroUsd: estimate });
  } catch (error) {
    return jsonError(c, error);
  }
});

api.post("/articles/:id/retry", async (c) => {
  const email = c.get("userEmail");
  const article = await ownedArticle(c.env, email, c.req.param("id"));
  if (!article) return c.json({ error: "文章不存在" }, 404);
  if (article.status !== "failed") return c.json({ error: "只有失败任务可以重试" }, 409);
  const failed = await c.env.DB.prepare(
    "SELECT step,item_id AS itemId FROM jobs WHERE article_id=? AND status='failed'"
  )
    .bind(article.id)
    .all<{ step: "extract" | "translate" | "voice" | "glossary" | "figures"; itemId: string }>();
  for (const job of failed.results) {
    await c.env.DB.prepare(
      "UPDATE jobs SET status='queued',error_message=NULL WHERE article_id=? AND step=? AND item_id=?"
    )
      .bind(article.id, job.step, job.itemId)
      .run();
    await c.env.PROCESSING_QUEUE.send({
      step: job.step,
      articleId: article.id,
      ownerEmail: email,
      sentenceId: job.itemId || undefined
    });
  }
  return c.json({ queued: failed.results.length });
});

api.post("/articles/:id/revoice", async (c) => {
  const email = c.get("userEmail");
  const article = await ownedArticle(c.env, email, c.req.param("id"));
  if (!article) return c.json({ error: "文章不存在" }, 404);
  if (article.status !== "ready") return c.json({ error: "只能重新生成已完成文章的音频" }, 409);

  const sentences = await c.env.DB.prepare(
    "SELECT id FROM sentences WHERE article_id=? ORDER BY created_at"
  )
    .bind(article.id)
    .all<{ id: string }>();
  if (!sentences.results.length) return c.json({ error: "文章没有可配音的句子" }, 409);

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE sentences SET audio_status='pending',voice_revision=voice_revision+1
       WHERE article_id=?`
    ).bind(article.id),
    c.env.DB.prepare(
      `INSERT INTO jobs(id,article_id,step,item_id,status,attempts,error_message,updated_at)
       VALUES (?,?,'voice','','queued',0,NULL,CURRENT_TIMESTAMP)
       ON CONFLICT(id) DO UPDATE SET status='queued',attempts=0,error_message=NULL,
       updated_at=CURRENT_TIMESTAMP`
    ).bind(`${article.id}:voice:`, article.id),
    c.env.DB.prepare(
      `UPDATE articles SET status='voicing',error_message=NULL,
       updated_at=CURRENT_TIMESTAMP WHERE id=?`
    ).bind(article.id)
  ]);
  await c.env.PROCESSING_QUEUE.send({
    step: "voice",
    articleId: article.id,
    ownerEmail: email
  });
  return c.json({ queued: 1 });
});

api.delete("/articles/:id", async (c) => {
  const email = c.get("userEmail");
  const article = await ownedArticle(c.env, email, c.req.param("id"));
  if (!article) return c.json({ error: "文章不存在" }, 404);
  const objects = await c.env.DB.prepare(
    `SELECT original_r2_key AS key FROM articles WHERE id=?
     UNION ALL SELECT audio_track_key AS key FROM articles WHERE id=?
     UNION ALL SELECT r2_key AS key FROM pages WHERE article_id=?
     UNION ALL SELECT audio_r2_key AS key FROM sentences WHERE article_id=?
     UNION ALL SELECT object_key AS key FROM article_figures WHERE article_id=?`
  )
    .bind(article.id, article.id, article.id, article.id, article.id)
    .all<{ key: string | null }>();
  const keys = [...new Set(objects.results.map((row) => row.key).filter(Boolean) as string[])];
  await deleteObjects(c.env, keys);
  await c.env.DB.prepare("DELETE FROM articles WHERE id=? AND owner_email=?")
    .bind(article.id, email)
    .run();
  return c.body(null, 204);
});

api.get("/articles/:id/source", async (c) => {
  const article = await ownedArticle(c.env, c.get("userEmail"), c.req.param("id"));
  if (!article?.original_r2_key) return c.json({ error: "原文件不存在" }, 404);
  const object = await getObject(c.env, article.original_r2_key);
  if (!object) return c.json({ error: "原文件不存在" }, 404);
  const contentType = object.contentType || "application/octet-stream";
  if (contentType.startsWith("image/")) {
    const pages = await c.env.DB.prepare(
      "SELECT id,position FROM pages WHERE article_id=? AND r2_key IS NOT NULL ORDER BY position"
    )
      .bind(article.id)
      .all<{ id: string; position: number }>();
    const escapeHtml = (value: string) =>
      value.replace(/[&<>"']/g, (character) => {
        const entities: Record<string, string> = {
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#039;"
        };
        return entities[character];
      });
    const images = pages.results
      .map(
        (page) =>
          `<figure><img src="/api/articles/${article.id}/pages/${page.id}" alt="第 ${page.position + 1} 页"><figcaption>第 ${page.position + 1} 页</figcaption></figure>`
      )
      .join("");
    return c.html(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(article.title)} · 原图</title><style>body{margin:0;padding:18px;background:#28231f;color:#eee6da;font-family:system-ui}header{max-width:900px;margin:0 auto 18px}h1{font-family:Georgia,serif;font-size:24px;font-weight:500}figure{max-width:900px;margin:0 auto 22px}img{display:block;width:100%;height:auto;background:#fff}figcaption{text-align:center;padding:7px;color:#bdb1a4;font-size:12px}</style></head><body><header><h1>${escapeHtml(article.title)}</h1></header>${images}</body></html>`);
  }
  return new Response(object.body, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(article.original_filename)}`
    }
  });
});

api.get("/articles/:articleId/pages/:pageId", async (c) => {
  const page = await c.env.DB.prepare(
    `SELECT p.r2_key AS key,p.mime_type AS mimeType FROM pages p
     JOIN articles a ON a.id=p.article_id
     WHERE p.id=? AND p.article_id=? AND a.owner_email=?`
  )
    .bind(c.req.param("pageId"), c.req.param("articleId"), c.get("userEmail"))
    .first<{ key: string | null; mimeType: string }>();
  if (!page?.key) return c.json({ error: "页面不存在" }, 404);
  const object = await getObject(c.env, page.key);
  return object
    ? new Response(object.body, {
        headers: { "Content-Type": object.contentType || page.mimeType }
      })
    : c.json({ error: "页面不存在" }, 404);
});

api.get("/articles/:articleId/figures/:figureId", async (c) => {
  const figure = await c.env.DB.prepare(
    `SELECT f.object_key AS key FROM article_figures f
     JOIN articles a ON a.id=f.article_id
     WHERE f.id=? AND f.article_id=? AND f.status='ready' AND a.owner_email=?`
  )
    .bind(c.req.param("figureId"), c.req.param("articleId"), c.get("userEmail"))
    .first<{ key: string | null }>();
  if (!figure?.key) return c.json({ error: "图表不存在" }, 404);
  const object = await getObject(c.env, figure.key);
  return object
    ? new Response(object.body, {
        headers: {
          "Content-Type": object.contentType,
          "Cache-Control": "private, max-age=86400"
        }
      })
    : c.json({ error: "图表不存在" }, 404);
});

api.get("/audio/:sentenceId", async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT s.audio_r2_key AS key FROM sentences s JOIN articles a ON a.id=s.article_id
     WHERE s.id=? AND a.owner_email=?`
  )
    .bind(c.req.param("sentenceId"), c.get("userEmail"))
    .first<{ key: string | null }>();
  if (!row?.key) return c.json({ error: "音频尚未生成" }, 404);
  const object = await getObject(c.env, row.key);
  return object
    ? new Response(object.body, {
      headers: {
        "Content-Type": object.contentType || "audio/wav",
        "Cache-Control": "private, max-age=86400"
      }
      })
    : c.json({ error: "音频不存在" }, 404);
});

api.get("/audio-track/:articleId", async (c) => {
  const article = await ownedArticle(c.env, c.get("userEmail"), c.req.param("articleId"));
  if (!article?.audio_track_key) return c.json({ error: "连续音轨尚未生成" }, 404);
  const rangeHeader = c.req.header("Range");
  if (!rangeHeader) {
    const object = await getObject(c.env, article.audio_track_key);
    if (!object) return c.json({ error: "连续音轨不存在" }, 404);
    return new Response(object.body, {
      headers: {
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=86400",
        "Content-Length": String(object.size),
        "Content-Type": object.contentType || "audio/wav"
      }
    });
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) return new Response(null, { status: 416 });
  const metadata = await c.env.DB.prepare(
    "SELECT size_bytes AS size FROM file_objects WHERE object_key=?"
  )
    .bind(article.audio_track_key)
    .first<{ size: number }>();
  if (!metadata?.size) return c.json({ error: "连续音轨不存在" }, 404);
  let start = match[1] ? Number(match[1]) : Math.max(0, metadata.size - Number(match[2] || 0));
  let end = match[2] && match[1] ? Number(match[2]) : metadata.size - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= metadata.size || end < start) {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${metadata.size}` }
    });
  }
  const object = await getObjectRange(c.env, article.audio_track_key, start, end);
  if (!object) return c.json({ error: "连续音轨不存在" }, 404);
  start = object.start;
  end = object.end;
  return new Response(object.body, {
    status: 206,
    headers: {
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=86400",
      "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${object.size}`,
      "Content-Type": object.contentType || "audio/wav"
    }
  });
});

const lookupSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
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
  required: ["lemma", "ipa", "partOfSpeech", "formLabel", "definitionsZh"]
};

type LookupAnalysis = {
  lemma: string;
  ipa: string;
  partOfSpeech: string;
  formLabel: string;
  definitionsZh: string[];
};

api.get("/pronunciations/:word", async (c) => {
  try {
    const word = c.req.param("word").toLowerCase().replace("’", "'").replace(/[^a-z'-]/g, "");
    if (!word || word.length > 80) return c.json({ error: "单词格式无效" }, 400);
    const accent = z.enum(["en-US", "en-GB"]).catch("en-US").parse(c.req.query("accent"));
    const hasYoudao = Boolean(c.env.YOUDAO_APP_ID && c.env.YOUDAO_APP_SECRET);
    const dictionary = hasYoudao ? null : await loadDictionaryBundle(c.env, word, accent);
    const result = hasYoudao
      ? { source: "youdao" as const, audioUrl: `/api/pronunciations/${encodeURIComponent(word)}/audio?accent=${encodeURIComponent(accent)}` }
      : selectDictionaryPronunciation(dictionary!.pronunciations, word, "");
    return c.json({
      word,
      accent,
      status: result ? "ready" : "missing",
      audioUrl: result?.audioUrl || null,
      source: result?.source || null
    });
  } catch (error) {
    return jsonError(c, error);
  }
});

api.get("/pronunciations/:word/audio", async (c) => {
  const word = c.req.param("word").toLowerCase().replace("’", "'").replace(/[^a-z'-]/g, "");
  if (!word || word.length > 80) return c.json({ error: "单词格式无效" }, 400);
  const accent = z.enum(["en-US", "en-GB"]).catch("en-US").parse(c.req.query("accent"));
  try {
    const upstream = await synthesizeYoudaoPronunciation(c.env, word, accent);
    return new Response(upstream.body, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": upstream.headers.get("Content-Type") || "audio/mpeg"
      }
    });
  } catch (youdaoError) {
    try {
      const dictionary = await loadDictionaryBundle(c.env, word, accent);
      const fallback = selectDictionaryPronunciation(dictionary.pronunciations, word, "");
      if (!fallback) throw youdaoError;
      const upstream = await fetch(fallback.audioUrl);
      if (!upstream.ok || !upstream.body) throw youdaoError;
      return new Response(upstream.body, {
        headers: {
          "Cache-Control": "no-store",
          "Content-Type": upstream.headers.get("Content-Type") || "audio/mpeg"
        }
      });
    } catch {
      return jsonError(c, youdaoError);
    }
  }
});

api.post("/lookup", async (c) => {
  const email = c.get("userEmail");
  try {
    const input = z
      .object({
        surface: z.string().trim().min(1).max(80),
        sentence: z.string().trim().min(1).max(2000)
      })
      .parse(await c.req.json());
    const normalized = input.surface.toLowerCase().replace("’", "'").replace(/[^a-z'-]/g, "");
    const cacheKey = `${normalized}:${input.sentence.toLowerCase()}`;
    const cache = await c.env.DB.prepare(
      `SELECT id,surface,lemma,ipa,meaning_zh AS meaningZh,sentence,
        part_of_speech AS partOfSpeech,form_label AS formLabel,
        definitions_zh_json AS definitionsZhJson
       FROM lookup_cache WHERE owner_email=? AND cache_key=?`
    )
      .bind(email, cacheKey)
      .first<{
        id: string;
        surface: string;
        lemma: string;
        ipa: string;
        meaningZh: string;
        sentence: string;
        partOfSpeech: string | null;
        formLabel: string | null;
        definitionsZhJson: string | null;
      }>();
    const settings = await c.env.DB.prepare(
      "SELECT accent,monthly_budget_micro_usd AS budget FROM settings WHERE owner_email=?"
    )
      .bind(email)
      .first<{ accent: "en-US" | "en-GB"; budget: number }>();
    const accent = settings?.accent || "en-US";
    const cachedDefinitionsZh = parsedArray<string>(cache?.definitionsZhJson);
    const hasExpandedCache = Boolean(cache?.partOfSpeech && cachedDefinitionsZh.length);
    if (!hasExpandedCache && (await currentSpend(c.env, email)) + 50_000 > Number(settings?.budget || 5_000_000)) {
      throw new Error("本月 AI 预算不足，暂时不能查询新单词");
    }
    const analysisPromise = hasExpandedCache
      ? Promise.resolve({
          data: {
            lemma: cache!.lemma,
            ipa: cache!.ipa,
            partOfSpeech: cache!.partOfSpeech!,
            formLabel: cache!.formLabel || "",
            definitionsZh: cachedDefinitionsZh
          } satisfies LookupAnalysis,
          inputTokens: 0,
          outputTokens: 0
        })
      : structuredResponse<LookupAnalysis>(c.env, {
          prompt:
            "Analyze the selected English word for a bilingual learner's dictionary card. " +
            "Return its dictionary lemma, IPA for the SELECTED SURFACE FORM, part of speech in this sentence, " +
            "and up to four distinct concise Simplified Chinese common meanings. Put the meaning used in the " +
            "sentence first, followed by other useful common meanings. formLabel must be an empty string when " +
            "the selected form is an independent headword; for an inflected form, use concise English such as " +
            "'past tense and past participle of ground'.\n" +
            `SELECTED WORD: ${input.surface}\nSENTENCE: ${input.sentence}`,
          schemaName: "dictionary_card_analysis",
          schema: lookupSchema,
          model: "qwen3.5-flash",
          maxTokens: 400
        });
    const [analysisResult, surfaceDictionary] = await Promise.all([
      analysisPromise,
      loadDictionaryBundle(c.env, normalized, accent)
    ]);
    const analysis = analysisResult.data;
    const lemma = analysis.lemma.trim().toLowerCase() || normalized;
    const partOfSpeech = analysis.partOfSpeech.trim().toLowerCase();
    const definitionsZh = analysis.definitionsZh.map((item) => item.trim()).filter(Boolean).slice(0, 4);
    const hasMatchingSurfaceDefinition = surfaceDictionary.definitions.some((entry) =>
      entry.partOfSpeech.toLowerCase().includes(partOfSpeech.split(" ")[0])
    );
    let lemmaDefinitions: DictionaryDefinitionGroup[] = [];
    if (!hasMatchingSurfaceDefinition && lemma !== normalized) {
      const lemmaDictionary = await loadDictionaryBundle(c.env, lemma, accent);
      lemmaDefinitions = lemmaDictionary.definitions;
    }
    const definitionsEn = selectDictionaryDefinitions(
      surfaceDictionary.definitions,
      lemmaDefinitions,
      partOfSpeech
    );
    const selectedPronunciation = c.env.YOUDAO_APP_ID && c.env.YOUDAO_APP_SECRET
      ? {
          source: "youdao" as const,
          audioUrl: `/api/pronunciations/${encodeURIComponent(normalized)}/audio?accent=${encodeURIComponent(accent)}`
        }
      : selectDictionaryPronunciation(
          surfaceDictionary.pronunciations,
          normalized,
          partOfSpeech
        );
    const pronunciation: PronunciationResult = {
      word: normalized,
      accent,
      status: selectedPronunciation ? "ready" : "missing",
      audioUrl: selectedPronunciation?.audioUrl || null,
      source: selectedPronunciation?.source || null
    };
    const ipa = surfaceDictionary.ipa || analysis.ipa.trim() || cache?.ipa || "";
    const id = cache?.id || crypto.randomUUID();
    const meaningZh = definitionsZh[0] || cache?.meaningZh || "";
    const writes = [
      c.env.DB.prepare(
        `INSERT INTO lookup_cache(
           id,owner_email,cache_key,surface,lemma,ipa,meaning_zh,sentence,audio_r2_key,
           part_of_speech,form_label,definitions_zh_json
         ) VALUES (?,?,?,?,?,?,?,?,NULL,?,?,?)
         ON CONFLICT(owner_email,cache_key) DO UPDATE SET
           surface=excluded.surface,lemma=excluded.lemma,ipa=excluded.ipa,
           meaning_zh=excluded.meaning_zh,part_of_speech=excluded.part_of_speech,
           form_label=excluded.form_label,definitions_zh_json=excluded.definitions_zh_json`
      ).bind(
        id,
        email,
        cacheKey,
        input.surface,
        lemma,
        ipa,
        meaningZh,
        input.sentence,
        partOfSpeech,
        analysis.formLabel.trim() || null,
        JSON.stringify(definitionsZh)
      )
    ];
    if (analysisResult.inputTokens || analysisResult.outputTokens) {
      writes.push(
        c.env.DB.prepare(
          `INSERT OR IGNORE INTO usage_ledger(id,owner_email,kind,amount_micro_usd,input_units,output_units,idempotency_key)
           VALUES (?,?,'lookup',?,?,?,?)`
        ).bind(
          crypto.randomUUID(),
          email,
          analysisResult.inputTokens + analysisResult.outputTokens * 6,
          analysisResult.inputTokens,
          analysisResult.outputTokens,
          `lookup-card:${id}`
        )
      );
    }
    await c.env.DB.batch(writes);
    return c.json({
      surface: input.surface,
      lemma,
      ipa,
      partOfSpeech,
      formLabel: analysis.formLabel.trim() || null,
      meaningZh,
      definitionsZh,
      definitionsEn,
      sentence: input.sentence,
      audioUrl: pronunciation.audioUrl,
      pronunciation
    });
  } catch (error) {
    return jsonError(c, error);
  }
});

api.get("/lookup/audio/:id", async (c) => {
  const email = c.get("userEmail");
  const row = await c.env.DB.prepare(
    `SELECT l.id,l.lemma,l.audio_r2_key AS key,s.accent
     FROM lookup_cache l JOIN settings s ON s.owner_email=l.owner_email
     WHERE l.owner_email=? AND l.id=?`
  )
    .bind(email, c.req.param("id"))
    .first<{ id: string; lemma: string; key: string | null; accent: "en-US" | "en-GB" }>();
  if (!row) return c.json({ error: "发音不存在" }, 404);
  if (!row.key || row.key === "processing") return c.json({ error: "发音尚未缓存" }, 404);
  if (row.key.startsWith("https://")) {
    const upstreamUrl = new URL(row.key);
    if (!new Set(["ssl.gstatic.com", "api.dictionaryapi.dev"]).has(upstreamUrl.hostname)) {
      return c.json({ error: "发音来源无效" }, 400);
    }
    const upstream = await fetch(upstreamUrl, { redirect: "follow" });
    if (!upstream.ok || !upstream.body) return c.json({ error: "发音暂时不可用" }, 502);
    return new Response(upstream.body, {
      headers: {
        "Cache-Control": "private, max-age=604800",
        "Content-Type": upstream.headers.get("Content-Type") || "audio/mpeg"
      }
    });
  }
  const object = await getObject(c.env, row.key);
  return object
    ? new Response(object.body, {
        headers: { "Content-Type": object.contentType || "audio/wav" }
      })
    : c.json({ error: "发音不存在" }, 404);
});

api.get("/vocabulary", async (c) => {
  const search = `%${c.req.query("q") || ""}%`;
  const articleId = c.req.query("articleId") || "";
  const mastered = c.req.query("mastered");
  const result = await c.env.DB.prepare(
    `SELECT v.id,v.article_id AS articleId,a.title AS articleTitle,v.surface,v.lemma,v.ipa,
      v.meaning_zh AS meaningZh,v.sentence_snapshot AS sentence,v.mastered,v.created_at AS createdAt,
      v.part_of_speech AS partOfSpeech,v.form_label AS formLabel,
      v.definitions_zh_json AS definitionsZhJson,v.definitions_en_json AS definitionsEnJson
     FROM vocabulary v JOIN articles a ON a.id=v.article_id
     WHERE v.owner_email=? AND (
       v.surface LIKE ? OR v.lemma LIKE ? OR v.meaning_zh LIKE ? OR v.definitions_zh_json LIKE ?
     )
       AND (?='' OR v.article_id=?)
       AND (? IS NULL OR v.mastered=CAST(? AS INTEGER))
     ORDER BY v.mastered,v.created_at DESC`
  )
    .bind(
      c.get("userEmail"),
      search,
      search,
      search,
      search,
      articleId,
      articleId,
      mastered ?? null,
      mastered ?? null
    )
    .all<any>();
  return c.json(
    result.results.map((item) => ({
      ...item,
      mastered: Boolean(item.mastered),
      definitionsZh: parsedArray<string>(item.definitionsZhJson).length
        ? parsedArray<string>(item.definitionsZhJson)
        : [item.meaningZh],
      definitionsEn: parsedArray<DictionaryDefinitionGroup>(item.definitionsEnJson)
    }))
  );
});

api.post("/vocabulary", async (c) => {
  try {
    const input = z
      .object({
        articleId: z.string().uuid(),
        sentenceId: z.string().uuid().nullable().optional(),
        surface: z.string().min(1).max(80),
        lemma: z.string().min(1).max(80),
        ipa: z.string().max(100),
        partOfSpeech: z.string().max(80).default(""),
        formLabel: z.string().max(160).nullable().default(null),
        meaningZh: z.string().min(1).max(500),
        definitionsZh: z.array(z.string().min(1).max(500)).min(1).max(4).optional(),
        definitionsEn: z
          .array(
            z.object({
              headword: z.string().max(80),
              partOfSpeech: z.string().max(80),
              senses: z.array(z.string().min(1).max(1000)).max(3)
            })
          )
          .max(3)
          .default([]),
        sentence: z.string().min(1).max(2000)
      })
      .parse(await c.req.json());
    const article = await ownedArticle(c.env, c.get("userEmail"), input.articleId);
    if (!article) return c.json({ error: "文章不存在" }, 404);
    const id = crypto.randomUUID();
    await c.env.DB.prepare(
      `INSERT INTO vocabulary(
         id,owner_email,article_id,sentence_id,surface,lemma,ipa,meaning_zh,sentence_snapshot,
         part_of_speech,form_label,definitions_zh_json,definitions_en_json
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(owner_email,article_id,lemma,sentence_snapshot)
       DO UPDATE SET surface=excluded.surface,ipa=excluded.ipa,meaning_zh=excluded.meaning_zh,
         part_of_speech=excluded.part_of_speech,form_label=excluded.form_label,
         definitions_zh_json=excluded.definitions_zh_json,definitions_en_json=excluded.definitions_en_json`
    )
      .bind(
        id,
        c.get("userEmail"),
        input.articleId,
        input.sentenceId || null,
        input.surface,
        input.lemma,
        input.ipa,
        input.meaningZh,
        input.sentence,
        input.partOfSpeech,
        input.formLabel,
        JSON.stringify(input.definitionsZh?.length ? input.definitionsZh : [input.meaningZh]),
        JSON.stringify(input.definitionsEn)
      )
      .run();
    return c.json({ id }, 201);
  } catch (error) {
    return jsonError(c, error);
  }
});

api.patch("/vocabulary/:id", async (c) => {
  const input = z.object({ mastered: z.boolean() }).parse(await c.req.json());
  const result = await c.env.DB.prepare(
    "UPDATE vocabulary SET mastered=? WHERE id=? AND owner_email=?"
  )
    .bind(input.mastered ? 1 : 0, c.req.param("id"), c.get("userEmail"))
    .run();
  return Number(result.meta.changes || 0)
    ? c.json({ ok: true })
    : c.json({ error: "生词不存在" }, 404);
});

api.delete("/vocabulary/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM vocabulary WHERE id=? AND owner_email=?")
    .bind(c.req.param("id"), c.get("userEmail"))
    .run();
  return c.body(null, 204);
});

api.put("/progress/:articleId", async (c) => {
  try {
    const input = z
      .object({
        sentenceId: z.string().uuid().nullable().optional(),
        progress: z.number().min(0).max(1),
        secondsDelta: z.number().int().min(0).max(300)
      })
      .parse(await c.req.json());
    const article = await ownedArticle(c.env, c.get("userEmail"), c.req.param("articleId"));
    if (!article) return c.json({ error: "文章不存在" }, 404);
    await c.env.DB.prepare(
      `INSERT INTO reading_progress(owner_email,article_id,sentence_id,progress,seconds_spent)
       VALUES (?,?,?,?,?)
       ON CONFLICT(owner_email,article_id) DO UPDATE SET
         sentence_id=excluded.sentence_id,progress=MAX(reading_progress.progress,excluded.progress),
         seconds_spent=reading_progress.seconds_spent+excluded.seconds_spent,updated_at=CURRENT_TIMESTAMP`
    )
      .bind(
        c.get("userEmail"),
        article.id,
        input.sentenceId || null,
        input.progress,
        input.secondsDelta
      )
      .run();
    return c.json({ ok: true });
  } catch (error) {
    return jsonError(c, error);
  }
});

api.post("/checkins/:articleId", async (c) => {
  const email = c.get("userEmail");
  const article = await ownedArticle(c.env, email, c.req.param("articleId"));
  if (!article) return c.json({ error: "文章不存在" }, 404);
  const date = shanghaiDate();
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT OR IGNORE INTO checkins(id,owner_email,article_id,checkin_date) VALUES (?,?,?,?)"
    ).bind(crypto.randomUUID(), email, article.id, date),
    c.env.DB.prepare(
      "UPDATE articles SET completed_at=COALESCE(completed_at,CURRENT_TIMESTAMP),updated_at=CURRENT_TIMESTAMP WHERE id=?"
    ).bind(article.id),
    c.env.DB.prepare(
      `INSERT INTO reading_progress(owner_email,article_id,progress) VALUES (?,?,1)
       ON CONFLICT(owner_email,article_id) DO UPDATE SET progress=1,updated_at=CURRENT_TIMESTAMP`
    ).bind(email, article.id)
  ]);
  return c.json({ date });
});

api.get("/settings", async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT accent,voice,playback_rate AS playbackRate,sentence_gap_ms AS sentenceGapMs,
      translation_visible AS translationVisible,monthly_budget_micro_usd AS monthlyBudgetMicroUsd
     FROM settings WHERE owner_email=?`
  )
    .bind(c.get("userEmail"))
    .first<any>();
  return c.json({ ...row, translationVisible: Boolean(row?.translationVisible) } satisfies Settings);
});

api.patch("/settings", async (c) => {
  try {
    const input = z
      .object({
        accent: z.enum(["en-US", "en-GB"]),
        playbackRate: z.union([z.literal(0.75), z.literal(1), z.literal(1.25), z.literal(1.5)]),
        sentenceGapMs: z.union([z.literal(0), z.literal(1000), z.literal(2000)]),
        translationVisible: z.boolean(),
        monthlyBudgetMicroUsd: z.number().int().min(500_000).max(100_000_000)
      })
      .parse(await c.req.json());
    const voice = input.accent === "en-GB" ? "fable" : "nova";
    await c.env.DB.prepare(
      `UPDATE settings SET accent=?,voice=?,playback_rate=?,sentence_gap_ms=?,
       translation_visible=?,monthly_budget_micro_usd=?,updated_at=CURRENT_TIMESTAMP
       WHERE owner_email=?`
    )
      .bind(
        input.accent,
        voice,
        input.playbackRate,
        0,
        input.translationVisible ? 1 : 0,
        input.monthlyBudgetMicroUsd,
        c.get("userEmail")
      )
      .run();
    return c.json({ ...input, voice, sentenceGapMs: 0 });
  } catch (error) {
    return jsonError(c, error);
  }
});

api.get("/usage", async (c) => {
  const email = c.get("userEmail");
  const settings = await c.env.DB.prepare(
    "SELECT monthly_budget_micro_usd AS budget FROM settings WHERE owner_email=?"
  )
    .bind(email)
    .first<{ budget: number }>();
  return c.json({
    spentMicroUsd: await currentSpend(c.env, email),
    budgetMicroUsd: Number(settings?.budget || 5_000_000)
  });
});
