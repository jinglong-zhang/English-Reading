import { XMLParser } from "fast-xml-parser";
import type { DiscoveryTopic } from "../shared/types";
import type { Env } from "./env";
import { deleteObjects, putObject } from "./objectStore";

type SourceConfig = {
  key: string;
  name: string;
  feedUrl: string;
  siteUrl: string;
  allowedHosts: string[];
  defaultTopics: DiscoveryTopic[];
  licenseLabel: string;
  licenseUrl: string;
  paragraphSelector: string;
  figureSelector: string;
  transformArticleUrl?: (url: URL) => URL;
};

const voaLicense = "VOA public domain / educational use; credit required";

export const DISCOVERY_SOURCES: SourceConfig[] = [
  {
    key: "voa-as-it-is",
    name: "VOA Learning English",
    feedUrl: "https://learningenglish.voanews.com/api/zkm-ql-vomx-tpej-rqi",
    siteUrl: "https://learningenglish.voanews.com",
    allowedHosts: ["learningenglish.voanews.com"],
    defaultTopics: ["world", "lifestyle"],
    licenseLabel: voaLicense,
    licenseUrl: "https://learningenglish.voanews.com/p/6861.html",
    paragraphSelector: "article.article .article-body p",
    figureSelector: "article.article .article-body figure",
    transformArticleUrl: voaAmpUrl
  },
  {
    key: "voa-arts-culture",
    name: "VOA Learning English",
    feedUrl: "https://learningenglish.voanews.com/api/zpyp_l-vomx-tpe_rym",
    siteUrl: "https://learningenglish.voanews.com",
    allowedHosts: ["learningenglish.voanews.com"],
    defaultTopics: ["culture"],
    licenseLabel: voaLicense,
    licenseUrl: "https://learningenglish.voanews.com/p/6861.html",
    paragraphSelector: "article.article .article-body p",
    figureSelector: "article.article .article-body figure",
    transformArticleUrl: voaAmpUrl
  },
  {
    key: "voa-health-lifestyle",
    name: "VOA Learning English",
    feedUrl: "https://learningenglish.voanews.com/api/zmmpql-vomx-tpey-_q",
    siteUrl: "https://learningenglish.voanews.com",
    allowedHosts: ["learningenglish.voanews.com"],
    defaultTopics: ["health", "lifestyle"],
    licenseLabel: voaLicense,
    licenseUrl: "https://learningenglish.voanews.com/p/6861.html",
    paragraphSelector: "article.article .article-body p",
    figureSelector: "article.article .article-body figure",
    transformArticleUrl: voaAmpUrl
  },
  {
    key: "voa-science-technology",
    name: "VOA Learning English",
    feedUrl: "https://learningenglish.voanews.com/api/zmg_pl-vomx-tpeymtm",
    siteUrl: "https://learningenglish.voanews.com",
    allowedHosts: ["learningenglish.voanews.com"],
    defaultTopics: ["science", "technology"],
    licenseLabel: voaLicense,
    licenseUrl: "https://learningenglish.voanews.com/p/6861.html",
    paragraphSelector: "article.article .article-body p",
    figureSelector: "article.article .article-body figure",
    transformArticleUrl: voaAmpUrl
  },
  {
    key: "global-voices",
    name: "Global Voices",
    feedUrl: "https://globalvoices.org/feed/",
    siteUrl: "https://globalvoices.org",
    allowedHosts: ["globalvoices.org", "www.globalvoices.org"],
    defaultTopics: ["world", "culture"],
    licenseLabel: "Creative Commons Attribution 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
    paragraphSelector: ".entry p",
    figureSelector: ".entry figure"
  },
  {
    key: "our-world-in-data",
    name: "Our World in Data",
    feedUrl: "https://ourworldindata.org/atom.xml",
    siteUrl: "https://ourworldindata.org",
    allowedHosts: ["ourworldindata.org", "www.ourworldindata.org"],
    defaultTopics: ["world"],
    licenseLabel: "Creative Commons Attribution",
    licenseUrl: "https://ourworldindata.org/about",
    paragraphSelector: "article p",
    figureSelector: "article figure"
  },
  {
    key: "nasa-jpl",
    name: "NASA/JPL",
    feedUrl: "https://www.jpl.nasa.gov/feeds/news/",
    siteUrl: "https://www.jpl.nasa.gov/news",
    allowedHosts: ["www.jpl.nasa.gov", "jpl.nasa.gov"],
    defaultTopics: ["science", "technology"],
    licenseLabel: "NASA/JPL personal educational use",
    licenseUrl: "https://www.nasa.gov/nasa-brand-center/images-and-media/",
    paragraphSelector: ".BlockText p",
    figureSelector: ".BlockText figure"
  }
];

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false
});

const readerUserAgent =
  "Mozilla/5.0 (compatible; TheDailyMargin/1.0; +https://foreign-press-reading.daily-margin-reader.workers.dev)";

function voaAmpUrl(url: URL) {
  const match = url.pathname.match(/\/a\/(?:[^/]+\/)?(\d+)\.html$/);
  return match ? new URL(`/amp/${match[1]}.html`, url.origin) : url;
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function textValue(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value && typeof value === "object" && "#text" in value) {
    return textValue((value as Record<string, unknown>)["#text"]);
  }
  return "";
}

export function plainText(value: string) {
  return value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/\s+/g, " ")
    .trim();
}

function canonicalUrl(value: string) {
  const url = new URL(value);
  url.hash = "";
  const parameterKeys: string[] = [];
  url.searchParams.forEach((_value, key) => parameterKeys.push(key));
  for (const key of parameterKeys) {
    if (/^(utm_|fbclid|gclid)/i.test(key)) url.searchParams.delete(key);
  }
  if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/$/, "");
  return url.toString();
}

function linkValue(value: unknown) {
  for (const link of asArray(value as any)) {
    if (typeof link === "string") return link;
    if (link?.["@_rel"] === "alternate" && link?.["@_href"]) return String(link["@_href"]);
  }
  const first = asArray(value as any)[0];
  return first?.["@_href"] ? String(first["@_href"]) : "";
}

const businessPattern = /\b(?:business(?:es)?|econom(?:y|ic|ics)|macroeconom(?:y|ic|ics)|financ(?:e|ial|ing)|stock(?:s)?|stock market|shareholder|corporat(?:e|ion)|compan(?:y|ies)|market(?:s)?|commerce|commercial|banking|central bank|monetary policy|inflation|interest rates?|gross domestic product|gdp|tariffs?)\b/i;
const healthPattern = /\b(?:health|medical|medicine|disease|cancer|hospital|doctor|patient|nutrition|diet|mental health|well[- ]?being|exercise|sleep|therapy|vaccine|virus|infection|mortality|deaths?|life expectancy|dementia|diabetes|cardiovascular|obesity)\b/i;
const environmentPattern = /\b(?:climate|environment(?:al)?|pollution|carbon|emissions?|energy|deforestation|forests?|biodiversity|ecosystems?|ecology|wildlife|conservation|renewable|fossil fuels?|global warming|sea levels?|water quality|air quality|recycling|waste|nature)\b/i;

export function isBusinessContent(value: string) {
  return businessPattern.test(value);
}

function topicValues(config: SourceConfig, title: string, summary: string, categories: string[]) {
  const haystack = [title, summary, ...categories].join(" ").toLowerCase();
  const topics = new Set<DiscoveryTopic>(config.defaultTopics);
  if (/tech|digital|internet|artificial intelligence|innovation/.test(haystack)) topics.add("technology");
  if (/science|research|study|space|astronomy|physics|biology|chemistry|scientist/.test(haystack)) topics.add("science");
  if (healthPattern.test(haystack)) topics.add("health");
  if (environmentPattern.test(haystack)) topics.add("environment");
  if (/culture|arts|music|film|history|literature|travel/.test(haystack)) topics.add("culture");
  if (/life|food|education|society/.test(haystack)) topics.add("lifestyle");
  return [...topics];
}

export function parseFeed(xml: string, config: SourceConfig) {
  const document = parser.parse(xml) as any;
  const rawItems = document?.rss?.channel?.item
    ? asArray(document.rss.channel.item)
    : asArray(document?.feed?.entry);
  return rawItems.flatMap((item: any) => {
    const urlValue = linkValue(item.link) || textValue(item.id);
    const title = plainText(textValue(item.title));
    const publishedValue = textValue(item.pubDate || item.published || item.updated);
    const publishedAt = new Date(publishedValue);
    if (!urlValue || !title || Number.isNaN(publishedAt.getTime())) return [];
    let url: string;
    try {
      url = canonicalUrl(urlValue);
    } catch {
      return [];
    }
    const author = plainText(
      textValue(item.creator || item.author?.name || item.author)
    );
    const categories = asArray(item.category).map((value) => plainText(textValue(value))).filter(Boolean);
    const summary = plainText(textValue(item.description || item.summary)).slice(0, 1200);
    if (isBusinessContent([title, summary, ...categories].join(" "))) return [];
    return [{
      externalId: plainText(textValue(item.guid || item.id)) || url,
      url,
      title: title.slice(0, 300),
      summary,
      author: author.slice(0, 200),
      publishedAt: publishedAt.toISOString(),
      topics: topicValues(config, title, summary, categories)
    }];
  });
}

async function fetchText(url: string, timeoutMs: number, maxBytes: number) {
  const response = await fetch(url, {
    headers: { "User-Agent": readerUserAgent, Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5" },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const length = Number(response.headers.get("content-length") || 0);
  if (length > maxBytes) throw new Error("响应内容过大");
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > maxBytes) throw new Error("响应内容过大");
  return new TextDecoder().decode(bytes);
}

async function syncSource(env: Env, config: SourceConfig, force = false) {
    const previous = await env.DB.prepare(
      "SELECT last_synced_at AS lastSyncedAt FROM discovery_sources WHERE source_key=?"
    ).bind(config.key).first<{ lastSyncedAt: string | null }>();
    if (!force && previous?.lastSyncedAt && Date.now() - new Date(previous.lastSyncedAt).getTime() < 15 * 60_000) {
      return { source: config.name, added: 0, updated: 0 };
    }
    await env.DB.prepare(
      `INSERT INTO discovery_sources(source_key,name,feed_url,site_url,license_label,license_url)
       VALUES (?,?,?,?,?,?)
       ON CONFLICT(source_key) DO UPDATE SET name=excluded.name,feed_url=excluded.feed_url,
         site_url=excluded.site_url,license_label=excluded.license_label,license_url=excluded.license_url,
         enabled=1,updated_at=CURRENT_TIMESTAMP`
    ).bind(config.key, config.name, config.feedUrl, config.siteUrl, config.licenseLabel, config.licenseUrl).run();
    try {
      const items = parseFeed(await fetchText(config.feedUrl, 20_000, 2 * 1024 * 1024), config);
      let added = 0;
      let updated = 0;
      for (const item of items) {
        const existing = await env.DB.prepare(
          `SELECT id FROM discovery_items
           WHERE (source_key=? AND external_id=?) OR canonical_url=? LIMIT 1`
        ).bind(config.key, item.externalId, item.url).first<{ id: string }>();
        const id = existing?.id || crypto.randomUUID();
        const write = existing
          ? await env.DB.prepare(
              `UPDATE discovery_items SET title=?,summary=?,author=?,published_at=?,topics=?,
                 source_name=?,license_label=?,license_url=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`
            ).bind(
              item.title, item.summary, item.author || null, item.publishedAt,
              item.topics.join(","), config.name, config.licenseLabel, config.licenseUrl, id
            ).run()
          : await env.DB.prepare(
              `INSERT INTO discovery_items(
                 id,source_key,external_id,canonical_url,title,summary,author,published_at,topics,
                 source_name,license_label,license_url
               ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
            ).bind(
              id, config.key, item.externalId, item.url, item.title, item.summary, item.author || null,
              item.publishedAt, item.topics.join(","), config.name, config.licenseLabel, config.licenseUrl
            ).run();
        if (Number(write.meta.changes || 0)) existing ? updated += 1 : added += 1;
      }
      await env.DB.prepare(
        "UPDATE discovery_sources SET last_synced_at=CURRENT_TIMESTAMP,last_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE source_key=?"
      ).bind(config.key).run();
      return { source: config.name, added, updated };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await env.DB.prepare(
        "UPDATE discovery_sources SET last_error=?,updated_at=CURRENT_TIMESTAMP WHERE source_key=?"
      ).bind(message.slice(0, 500), config.key).run();
      return { source: config.name, added: 0, updated: 0, error: message };
    }
}

export async function syncDiscoverySource(env: Env, sourceKey: string, force = false) {
  const config = DISCOVERY_SOURCES.find((source) => source.key === sourceKey);
  if (!config) throw new Error(`Unknown discovery source: ${sourceKey}`);
  return syncSource(env, config, force);
}

export async function syncDiscovery(env: Env, force = false) {
  const results = await Promise.all(
    DISCOVERY_SOURCES.map((config) => syncSource(env, config, force))
  );
  await env.DB.prepare(
    `DELETE FROM discovery_items
     WHERE published_at < datetime('now','-90 days')
       AND source_key!='voa-health-lifestyle'`
  ).run();
  await env.DB.prepare("DELETE FROM discovery_query_cache WHERE expires_at < CURRENT_TIMESTAMP").run();
  return results;
}

async function fetchAllowedArticle(config: SourceConfig, rawUrl: string) {
  let url = config.transformArticleUrl?.(new URL(rawUrl)) || new URL(rawUrl);
  for (let redirect = 0; redirect <= 3; redirect += 1) {
    if (url.protocol !== "https:" || !config.allowedHosts.includes(url.hostname.toLowerCase())) {
      throw new Error("原文地址不在允许的来源域名中");
    }
    const response = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": readerUserAgent, Accept: "text/html,application/xhtml+xml" },
      signal: AbortSignal.timeout(15_000)
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || redirect === 3) throw new Error("原文重定向次数过多");
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) throw new Error(`原文暂时无法访问 (${response.status})`);
    if (!(response.headers.get("content-type") || "").toLowerCase().includes("text/html")) {
      throw new Error("原文不是可处理的网页文章");
    }
    const length = Number(response.headers.get("content-length") || 0);
    if (length > 2 * 1024 * 1024) throw new Error("原文页面超过 2 MiB");
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > 2 * 1024 * 1024) throw new Error("原文页面超过 2 MiB");
    return new Response(bytes, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
  throw new Error("原文重定向失败");
}

export type DiscoveryFigureCandidate = {
  sourceUrl: string;
  altText: string;
  caption: string;
  width: number | null;
  height: number | null;
  afterParagraphIndex: number;
  anchorText: string;
};

type RawFigure = Omit<DiscoveryFigureCandidate, "sourceUrl"> & { sourceUrl: string };

const visualContentPattern =
  /\b(?:bar|line|area|pie|scatter|bubble|stacked|chart|graph|plot|map|diagram|infographic|visuali[sz]ation|data|trend|share|rate|distribution|comparison|flow|timeline|schematic|illustration)\b/i;
const decorativeImagePattern =
  /\b(?:logo|avatar|portrait|headshot|profile photo|thumbnail|featured image|social icon|advertisement|sponsor)\b/i;

export function isOwidGrapherUrl(sourceUrl: string) {
  try {
    const url = new URL(sourceUrl);
    return url.hostname.endsWith("ourworldindata.org") && /\/grapher\//.test(url.pathname);
  } catch {
    return false;
  }
}

export function shouldKeepFigure(_sourceKey: string, figure: Pick<DiscoveryFigureCandidate, "sourceUrl" | "altText" | "caption">) {
  const description = `${figure.altText} ${figure.caption}`.trim();
  if (!figure.sourceUrl || decorativeImagePattern.test(description)) return false;
  // OWID Grapher 图片本身就是数据图表（静态 PNG 快照），标题式 alt 和 by-uuid URL
  // 命不中通用关键词，需按来源直接保留。
  if (isOwidGrapherUrl(figure.sourceUrl)) return true;
  return visualContentPattern.test(`${description} ${figure.sourceUrl}`);
}

export function normalizeFigureUrl(rawUrl: string, articleUrl: string) {
  const url = new URL(rawUrl, articleUrl);
  if (url.protocol !== "https:") throw new Error("图表地址必须使用 HTTPS");
  if (url.hostname.endsWith("ourworldindata.org")) {
    if (/\/grapher\/by-uuid\//.test(url.pathname)) {
      // by-uuid 静态快照支持 imWidth 高清导出；默认 850px 在高分屏偏糊。
      url.search = "";
      url.searchParams.set("imWidth", "1350");
    } else if (/\/grapher\//.test(url.pathname)) {
      // slug 版 PNG 导出只接受无参请求；带交互态参数（含 imWidth、country、tab）会返回 500，
      // 因此丢弃全部查询串，取图表默认视图；同时清掉 &amp; 实体导致的脏参数。
      url.search = "";
    } else {
      url.pathname = url.pathname.replace(/\/w=\d+(?=\/|$)/, "/w=1350");
    }
  }
  return url.toString();
}

async function collectArticleContent(response: Response, config: SourceConfig, articleUrl: string) {
  const paragraphs: string[] = [];
  const figures: RawFigure[] = [];
  let paragraphBuffer: string | null = null;
  let activeFigure: RawFigure | null = null;
  let captionBuffer: string | null = null;
  const rewriter = new HTMLRewriter().on(config.paragraphSelector, {
    element(element) {
      paragraphBuffer = "";
      element.onEndTag(() => {
        const value = (paragraphBuffer || "").replace(/\s+/g, " ").trim();
        if (value.length >= 20) paragraphs.push(value);
        paragraphBuffer = null;
      });
    },
    text(chunk) {
      if (paragraphBuffer !== null) paragraphBuffer += chunk.text;
    }
  }).on(config.figureSelector, {
    element(element) {
      activeFigure = {
        sourceUrl: "",
        altText: "",
        caption: "",
        width: null,
        height: null,
        afterParagraphIndex: paragraphs.length - 1,
        anchorText: paragraphs.at(-1) || ""
      };
      element.onEndTag(() => {
        if (activeFigure?.sourceUrl) figures.push(activeFigure);
        activeFigure = null;
        captionBuffer = null;
      });
    }
  }).on(`${config.figureSelector} img`, {
    element(element) {
      if (!activeFigure || activeFigure.sourceUrl) return;
      activeFigure.sourceUrl = element.getAttribute("src") || element.getAttribute("data-src") || "";
      activeFigure.altText = (element.getAttribute("alt") || "").replace(/\s+/g, " ").trim();
      const width = Number(element.getAttribute("width") || 0);
      const height = Number(element.getAttribute("height") || 0);
      activeFigure.width = width > 0 ? width : null;
      activeFigure.height = height > 0 ? height : null;
    }
  }).on(`${config.figureSelector} figcaption`, {
    element(element) {
      captionBuffer = "";
      element.onEndTag(() => {
        if (activeFigure) activeFigure.caption = (captionBuffer || "").replace(/\s+/g, " ").trim();
        captionBuffer = null;
      });
    },
    text(chunk) {
      if (captionBuffer !== null) captionBuffer += chunk.text;
    }
  });
  await rewriter.transform(response).arrayBuffer();
  const filteredParagraphs = paragraphs.filter((value) =>
    !/^(Share|Read more|Sign up|Subscribe|Support our work|Related stories)/i.test(value)
  );
  const seenUrls = new Set<string>();
  const normalizedFigures = figures.flatMap((figure) => {
    try {
      const candidate = { ...figure, sourceUrl: normalizeFigureUrl(figure.sourceUrl, articleUrl) };
      if (!shouldKeepFigure(config.key, candidate) || seenUrls.has(candidate.sourceUrl)) return [];
      // 归一化后同一图表的多种交互态会折叠为同一 URL（如 OWID slug 图去参后重复），只保留首次出现。
      seenUrls.add(candidate.sourceUrl);
      return [candidate];
    } catch {
      return [];
    }
  }).slice(0, 20);
  return { paragraphs: filteredParagraphs, figures: normalizedFigures };
}

export async function extractDiscoveryArticle(sourceKey: string, url: string) {
  const config = DISCOVERY_SOURCES.find((source) => source.key === sourceKey);
  if (!config) throw new Error("该内容源当前不可用");
  const { paragraphs, figures } = await collectArticleContent(await fetchAllowedArticle(config, url), config, url);
  const text = paragraphs.join("\n\n");
  const words = text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)?.length || 0;
  if (words < 400) throw new Error("未能提取到足够的英文正文，请打开原文阅读");
  if (words > 8_000) throw new Error("文章超过 8,000 词，暂不支持自动处理");
  return { text, words, figures };
}

async function fetchAllowedFigure(config: SourceConfig, rawUrl: string) {
  let url = new URL(rawUrl);
  for (let redirect = 0; redirect <= 3; redirect += 1) {
    if (url.protocol !== "https:" || !config.allowedHosts.includes(url.hostname.toLowerCase())) {
      throw new Error("图表地址不在允许的来源域名中");
    }
    const response = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": readerUserAgent, Accept: "image/avif,image/webp,image/png,image/jpeg" },
      signal: AbortSignal.timeout(20_000)
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || redirect === 3) throw new Error("图表重定向次数过多");
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) throw new Error(`图表暂时无法访问 (${response.status})`);
    const contentType = (response.headers.get("content-type") || "").split(";")[0].toLowerCase();
    if (!new Set(["image/png", "image/jpeg", "image/webp", "image/avif"]).has(contentType)) {
      throw new Error("图表文件类型不受支持");
    }
    const length = Number(response.headers.get("content-length") || 0);
    if (length > 8 * 1024 * 1024) throw new Error("图表文件超过 8 MiB");
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > 8 * 1024 * 1024) throw new Error("图表文件超过 8 MiB");
    return { bytes, contentType };
  }
  throw new Error("图表重定向失败");
}

function normalizedAnchor(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function figureParagraphPosition(candidate: DiscoveryFigureCandidate, paragraphs: Array<{ position: number; sourceText: string }>) {
  if (candidate.afterParagraphIndex < 0 || !paragraphs.length) return -1;
  const anchor = normalizedAnchor(candidate.anchorText).slice(0, 140);
  if (anchor) {
    const exact = paragraphs.find((paragraph) => {
      const text = normalizedAnchor(paragraph.sourceText);
      return text.includes(anchor) || anchor.includes(text.slice(0, 100));
    });
    if (exact) return exact.position;
  }
  return paragraphs[Math.min(candidate.afterParagraphIndex, paragraphs.length - 1)].position;
}

export async function refreshArticleFigures(env: Env, articleId: string, ownerEmail: string) {
  const article = await env.DB.prepare(
    `SELECT a.source_url AS sourceUrl,d.source_key AS sourceKey,a.source
     FROM articles a LEFT JOIN discovery_items d ON d.id=a.discovery_item_id
     WHERE a.id=? AND a.owner_email=? AND a.origin_type='web'`
  ).bind(articleId, ownerEmail).first<{ sourceUrl: string | null; sourceKey: string | null; source: string | null }>();
  if (!article?.sourceUrl) throw new Error("网页文章缺少原文地址");
  const config = DISCOVERY_SOURCES.find((item) =>
    item.key === article.sourceKey || item.name === article.source
  );
  if (!config) throw new Error("无法识别网页文章来源");

  try {
    const content = await collectArticleContent(
      await fetchAllowedArticle(config, article.sourceUrl), config, article.sourceUrl
    );
    const paragraphs = await env.DB.prepare(
      "SELECT position,source_text AS sourceText FROM paragraphs WHERE article_id=? ORDER BY position"
    ).bind(articleId).all<{ position: number; sourceText: string }>();
    const old = await env.DB.prepare(
      "SELECT object_key AS objectKey FROM article_figures WHERE article_id=? AND object_key IS NOT NULL"
    ).bind(articleId).all<{ objectKey: string }>();
    const rows: Array<DiscoveryFigureCandidate & { objectKey: string | null; status: "ready" | "failed"; error: string | null }> = [];
    for (let position = 0; position < content.figures.length; position += 1) {
      const figure = content.figures[position];
      const objectKey = `figures/${ownerEmail}/${articleId}/${position}`;
      try {
        const image = await fetchAllowedFigure(config, figure.sourceUrl);
        await putObject(env, objectKey, image.bytes, image.contentType);
        rows.push({ ...figure, objectKey, status: "ready", error: null });
      } catch (error) {
        rows.push({
          ...figure,
          objectKey: null,
          status: "failed",
          error: (error instanceof Error ? error.message : String(error)).slice(0, 500)
        });
      }
    }
    const statements: D1PreparedStatement[] = [
      env.DB.prepare("DELETE FROM article_figures WHERE article_id=?").bind(articleId)
    ];
    rows.forEach((figure, position) => statements.push(env.DB.prepare(
      `INSERT INTO article_figures(
         id,article_id,position,after_paragraph_position,source_url,object_key,alt_text,caption,
         width,height,status,error_message
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
    ).bind(
      crypto.randomUUID(), articleId, position,
      figureParagraphPosition(figure, paragraphs.results), figure.sourceUrl, figure.objectKey,
      figure.altText, figure.caption, figure.width, figure.height, figure.status, figure.error
    )));
    statements.push(env.DB.prepare(
      "UPDATE articles SET figures_synced_at=CURRENT_TIMESTAMP,figures_error=NULL WHERE id=?"
    ).bind(articleId));
    for (let index = 0; index < statements.length; index += 40) {
      await env.DB.batch(statements.slice(index, index + 40));
    }
    const currentKeys = new Set(rows.map((row) => row.objectKey).filter(Boolean));
    const obsolete = old.results.map((row) => row.objectKey).filter((key) => !currentKeys.has(key));
    if (obsolete.length) await deleteObjects(env, obsolete);
    return { found: rows.length, ready: rows.filter((row) => row.status === "ready").length };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await env.DB.prepare("UPDATE articles SET figures_error=? WHERE id=?")
      .bind(message.slice(0, 500), articleId).run();
    throw error;
  }
}

export async function queueFigureBackfill(env: Env, limit = 100) {
  const articles = await env.DB.prepare(
    `SELECT a.id,a.owner_email AS ownerEmail
     FROM articles a LEFT JOIN jobs j ON j.article_id=a.id AND j.step='figures'
     WHERE a.origin_type='web' AND a.figures_synced_at IS NULL
       AND (j.id IS NULL OR j.status='failed')
     ORDER BY a.created_at DESC LIMIT ?`
  ).bind(limit).all<{ id: string; ownerEmail: string }>();
  const messages = [];
  for (const article of articles.results) {
    await env.DB.prepare(
      `INSERT INTO jobs(id,article_id,step,item_id,status) VALUES (?,?,'figures','','queued')
       ON CONFLICT(id) DO UPDATE SET status='queued',error_message=NULL,updated_at=CURRENT_TIMESTAMP`
    ).bind(`${article.id}:figures:`, article.id).run();
    messages.push({ body: { step: "figures" as const, articleId: article.id, ownerEmail: article.ownerEmail } });
  }
  if (messages.length) await env.PROCESSING_QUEUE.sendBatch(messages);
  return messages.length;
}
