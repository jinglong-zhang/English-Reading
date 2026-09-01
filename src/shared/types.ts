export const ARTICLE_STATUSES = [
  "uploading",
  "extracting",
  "needs_review",
  "queued",
  "translating",
  "voicing",
  "ready",
  "failed"
] as const;

export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];
export type QueueStep = "extract" | "translate" | "voice" | "glossary" | "figures";

export interface QueueMessage {
  step: QueueStep;
  articleId: string;
  ownerEmail: string;
  sentenceId?: string;
}

export interface ArticleSummary {
  id: string;
  title: string;
  titleZh: string | null;
  source: string | null;
  publishedAt: string | null;
  status: ArticleStatus;
  pageCount: number;
  progress: number;
  completedAt: string | null;
  createdAt: string;
  errorMessage?: string | null;
}

export const DISCOVERY_TOPICS = [
  "world",
  "technology",
  "science",
  "health",
  "environment",
  "culture",
  "lifestyle"
] as const;

export type DiscoveryTopic = (typeof DISCOVERY_TOPICS)[number];

export interface DiscoveryItem {
  id: string;
  title: string;
  summary: string;
  author: string | null;
  sourceName: string;
  publishedAt: string;
  topics: DiscoveryTopic[];
  sourceUrl: string;
  licenseLabel: string;
  importedArticleId: string | null;
}

export interface DiscoveryResponse {
  items: DiscoveryItem[];
  nextCursor: string | null;
  normalizedQuery: string | null;
}

export interface Sentence {
  id: string;
  paragraphId: string;
  position: number;
  sourceText: string;
  highlightedWords: string[];
  audioReady: boolean;
  durationMs: number | null;
  audioStartMs: number | null;
  audioEndMs: number | null;
}

export interface Paragraph {
  id: string;
  position: number;
  sourceText: string;
  translationZh: string | null;
  sentences: Sentence[];
}

export interface ArticleFigure {
  id: string;
  position: number;
  afterParagraphPosition: number;
  altText: string;
  caption: string;
  sourceUrl: string;
  width: number | null;
  height: number | null;
  available: boolean;
}

export interface ArticleDetail extends ArticleSummary {
  originalFilename: string | null;
  sourceUrl: string | null;
  sourceAuthor: string | null;
  sourceLicense: string | null;
  audioTrackReady: boolean;
  audioRevision: string | null;
  paragraphs: Paragraph[];
  figures: ArticleFigure[];
}

export interface Settings {
  accent: "en-US" | "en-GB";
  voice: "nova" | "fable";
  playbackRate: 0.75 | 1 | 1.25 | 1.5;
  sentenceGapMs: 0 | 1000 | 2000;
  translationVisible: boolean;
  monthlyBudgetMicroUsd: number;
}

export interface LookupResult {
  surface: string;
  lemma: string;
  ipa: string;
  partOfSpeech: string;
  formLabel: string | null;
  meaningZh: string;
  definitionsZh: string[];
  definitionsEn: DictionaryDefinitionGroup[];
  sentence: string;
  audioUrl: string | null;
  pronunciation: PronunciationResult;
}

export interface DictionaryDefinitionGroup {
  headword: string;
  partOfSpeech: string;
  senses: string[];
}

export interface PronunciationResult {
  word: string;
  accent: "en-US" | "en-GB";
  status: "ready" | "missing";
  audioUrl: string | null;
  source: "merriam-webster" | "dictionaryapi" | "youdao" | null;
}

export interface DashboardData {
  today: string;
  streak: number;
  checkedInToday: boolean;
  monthCheckins: string[];
  recentArticles: ArticleSummary[];
  activeArticle: ArticleSummary | null;
  vocabularyCount: number;
}
