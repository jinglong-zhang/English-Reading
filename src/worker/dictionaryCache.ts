import type {
  DictionaryDefinitionGroup,
  PronunciationResult
} from "../shared/types";
import type { Env } from "./env";
import {
  lookupFreeDictionary,
  lookupMerriamWebsterDictionary
} from "./dictionary";

type DictionaryEnvironment = Pick<Env, "DB" | "MERRIAM_WEBSTER_COLLEGIATE_KEY">;

type PronunciationCacheRow = {
  status: "ready" | "missing";
  source: "merriam-webster" | "dictionaryapi" | null;
  audioUrl: string | null;
  isFreshMissing: number;
  dictionaryHeadword?: string | null;
  entriesJson?: string | null;
};

export type DictionaryBundle = {
  definitions: DictionaryDefinitionGroup[];
  headword: string;
  ipa: string;
  pronunciation: PronunciationResult;
};

export function parsedArray<T>(value: string | null | undefined): T[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function loadDictionaryBundle(
  env: DictionaryEnvironment,
  word: string,
  accent: "en-US" | "en-GB"
): Promise<DictionaryBundle> {
  const cached = await env.DB.prepare(
    `SELECT status,source,audio_url AS audioUrl,dictionary_headword AS dictionaryHeadword,
      entries_json AS entriesJson,
      CASE WHEN checked_at >= datetime('now','-30 days') THEN 1 ELSE 0 END AS isFreshMissing
     FROM pronunciation_cache WHERE normalized_word=? AND accent=?`
  )
    .bind(word, accent)
    .first<PronunciationCacheRow>();
  const cachedDefinitions = parsedArray<DictionaryDefinitionGroup>(cached?.entriesJson);
  if (cachedDefinitions.length) {
    return {
      definitions: cachedDefinitions,
      headword: cached?.dictionaryHeadword || word,
      ipa: "",
      pronunciation: {
        word,
        accent,
        status: cached?.audioUrl ? "ready" : "missing",
        audioUrl: cached?.audioUrl || null,
        source: cached?.source || null
      }
    };
  }
  if (cached?.status === "missing" && cached.isFreshMissing) {
    return {
      definitions: [],
      headword: word,
      ipa: "",
      pronunciation: { word, accent, status: "missing", audioUrl: null, source: null }
    };
  }

  const freePromise = lookupFreeDictionary(word, accent);
  const merriamWasAttempted = Boolean(env.MERRIAM_WEBSTER_COLLEGIATE_KEY);
  const merriamPromise = merriamWasAttempted
    ? lookupMerriamWebsterDictionary(word, env.MERRIAM_WEBSTER_COLLEGIATE_KEY!)
    : Promise.resolve(null);
  const [freeResult, merriamResult] = await Promise.allSettled([freePromise, merriamPromise]);
  const free = freeResult.status === "fulfilled" ? freeResult.value : null;
  const merriam = merriamResult.status === "fulfilled" ? merriamResult.value : null;
  const merriamPronunciation = accent === "en-US" ? merriam?.pronunciation : null;
  const audioUrl = merriamPronunciation?.audioUrl || free?.audioUrl || cached?.audioUrl || null;
  const source = merriamPronunciation
    ? "merriam-webster"
    : free?.audioUrl
      ? "dictionaryapi"
      : cached?.source || null;
  const definitions = merriam?.definitions || [];
  const headword = merriam?.headword || word;
  const authoritativeLookupSucceeded = merriamWasAttempted && merriamResult.status === "fulfilled";
  const status = audioUrl || definitions.length ? "ready" : "missing";
  if (status === "ready" || authoritativeLookupSucceeded) {
    await env.DB.prepare(
      `INSERT INTO pronunciation_cache(
         id,normalized_word,accent,status,source,audio_url,dictionary_headword,entries_json,checked_at
       ) VALUES (?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
       ON CONFLICT(normalized_word,accent) DO UPDATE SET
         status=excluded.status,source=excluded.source,audio_url=excluded.audio_url,
         dictionary_headword=excluded.dictionary_headword,entries_json=excluded.entries_json,
         checked_at=CURRENT_TIMESTAMP`
    )
      .bind(
        crypto.randomUUID(),
        word,
        accent,
        status,
        source,
        audioUrl,
        headword,
        definitions.length ? JSON.stringify(definitions) : null
      )
      .run();
  }
  return {
    definitions,
    headword,
    ipa: free?.ipa || "",
    pronunciation: { word, accent, status: audioUrl ? "ready" : "missing", audioUrl, source }
  };
}
