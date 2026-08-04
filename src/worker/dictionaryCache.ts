import type { DictionaryDefinitionGroup } from "../shared/types";
import type { Env } from "./env";
import {
  type DictionaryPronunciationCandidate,
  lookupFreeDictionary,
  lookupMerriamWebsterDictionary
} from "./dictionary";

type DictionaryEnvironment = Pick<Env, "DB" | "MERRIAM_WEBSTER_COLLEGIATE_KEY">;
const DICTIONARY_PARSER_VERSION = 2;

type PronunciationCacheRow = {
  status: "ready" | "missing";
  isFreshMissing: number;
  dictionaryHeadword?: string | null;
  entriesJson?: string | null;
  pronunciationsJson?: string | null;
  dictionaryIpa?: string | null;
  parserVersion?: number | null;
};

export type DictionaryBundle = {
  definitions: DictionaryDefinitionGroup[];
  headword: string;
  ipa: string;
  pronunciations: DictionaryPronunciationCandidate[];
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
    `SELECT status,dictionary_headword AS dictionaryHeadword,entries_json AS entriesJson,
      pronunciations_json AS pronunciationsJson,dictionary_ipa AS dictionaryIpa,
      parser_version AS parserVersion,
      CASE WHEN checked_at >= datetime('now','-30 days') THEN 1 ELSE 0 END AS isFreshMissing
     FROM pronunciation_cache WHERE normalized_word=? AND accent=?`
  )
    .bind(word, accent)
    .first<PronunciationCacheRow>();
  const current = Number(cached?.parserVersion) === DICTIONARY_PARSER_VERSION;
  if (current) {
    const definitions = parsedArray<DictionaryDefinitionGroup>(cached?.entriesJson);
    const pronunciations = parsedArray<DictionaryPronunciationCandidate>(cached?.pronunciationsJson);
    if (definitions.length || pronunciations.length || (cached?.status === "missing" && cached.isFreshMissing)) {
      return {
        definitions,
        headword: cached?.dictionaryHeadword || word,
        ipa: cached?.dictionaryIpa || "",
        pronunciations
      };
    }
  }

  const freePromise = lookupFreeDictionary(word, accent);
  const merriamWasAttempted = Boolean(env.MERRIAM_WEBSTER_COLLEGIATE_KEY);
  const merriamPromise = merriamWasAttempted
    ? lookupMerriamWebsterDictionary(word, env.MERRIAM_WEBSTER_COLLEGIATE_KEY!)
    : Promise.resolve(null);
  const [freeResult, merriamResult] = await Promise.allSettled([freePromise, merriamPromise]);
  const free = freeResult.status === "fulfilled" ? freeResult.value : null;
  const merriam = merriamResult.status === "fulfilled" ? merriamResult.value : null;
  const pronunciations = [
    ...(accent === "en-US" ? merriam?.pronunciations || [] : []),
    ...(free?.audioUrl
      ? [{
          form: word,
          partOfSpeech: "",
          audioUrl: free.audioUrl,
          source: "dictionaryapi" as const
        }]
      : [])
  ];
  const definitions = merriam?.definitions || [];
  const headword = merriam?.headword || word;
  const authoritativeLookupSucceeded = merriamWasAttempted && merriamResult.status === "fulfilled";
  const status = pronunciations.length || definitions.length ? "ready" : "missing";
  if (status === "ready" || authoritativeLookupSucceeded) {
    const defaultPronunciation = pronunciations[0] || null;
    await env.DB.prepare(
      `INSERT INTO pronunciation_cache(
         id,normalized_word,accent,status,source,audio_url,dictionary_headword,entries_json,
         pronunciations_json,dictionary_ipa,parser_version,checked_at
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
       ON CONFLICT(normalized_word,accent) DO UPDATE SET
         status=excluded.status,source=excluded.source,audio_url=excluded.audio_url,
         dictionary_headword=excluded.dictionary_headword,entries_json=excluded.entries_json,
         pronunciations_json=excluded.pronunciations_json,dictionary_ipa=excluded.dictionary_ipa,
         parser_version=excluded.parser_version,checked_at=CURRENT_TIMESTAMP`
    )
      .bind(
        crypto.randomUUID(), word, accent, status,
        defaultPronunciation?.source || null, defaultPronunciation?.audioUrl || null,
        headword, definitions.length ? JSON.stringify(definitions) : null,
        pronunciations.length ? JSON.stringify(pronunciations) : null,
        free?.ipa || null, DICTIONARY_PARSER_VERSION
      )
      .run();
  }
  return { definitions, headword, ipa: free?.ipa || "", pronunciations };
}
