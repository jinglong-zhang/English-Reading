export type DictionaryResult = {
  lemma: string;
  ipa: string;
  audioUrl: string | null;
};

export type PronunciationSource = "merriam-webster" | "dictionaryapi" | "youdao";

export type PronunciationLookup = {
  audioUrl: string;
  source: PronunciationSource;
};

export type DictionaryPronunciationCandidate = PronunciationLookup & {
  form: string;
  partOfSpeech: string;
};

export type DictionaryDefinitionGroup = {
  headword: string;
  partOfSpeech: string;
  senses: string[];
};

export type MerriamWebsterDictionaryResult = {
  headword: string;
  definitions: DictionaryDefinitionGroup[];
  pronunciations: DictionaryPronunciationCandidate[];
};

function normalizedPart(value: string) {
  const part = value.toLowerCase().trim().split(/[\s,;/]+/)[0];
  if (part === "adverb") return "adverb";
  if (part === "adjective") return "adjective";
  if (part === "noun") return "noun";
  if (part === "verb") return "verb";
  return part;
}

function partsMatch(left: string, right: string) {
  const a = normalizedPart(left);
  const b = normalizedPart(right);
  return Boolean(a && b && (a === b || left.toLowerCase().includes(b)));
}

export function selectDictionaryDefinitions(
  surfaceDefinitions: DictionaryDefinitionGroup[],
  lemmaDefinitions: DictionaryDefinitionGroup[],
  partOfSpeech: string
) {
  const matchingSurface = surfaceDefinitions.filter((entry) =>
    partsMatch(entry.partOfSpeech, partOfSpeech)
  );
  if (matchingSurface.length) return matchingSurface.slice(0, 3);
  return lemmaDefinitions
    .filter((entry) => partsMatch(entry.partOfSpeech, partOfSpeech))
    .slice(0, 3);
}

export function selectDictionaryPronunciation(
  candidates: DictionaryPronunciationCandidate[],
  requestedWord: string,
  partOfSpeech: string
): PronunciationLookup | null {
  const exact = candidates.filter((candidate) => lexicalKey(candidate.form) === lexicalKey(requestedWord));
  if (!partOfSpeech) {
    const merriam = exact.find((candidate) => candidate.source === "merriam-webster");
    const free = exact.find((candidate) => candidate.source === "dictionaryapi");
    return merriam || free || null;
  }
  const preferred = exact.find(
    (candidate) => candidate.source === "merriam-webster" && partsMatch(candidate.partOfSpeech, partOfSpeech)
  );
  const untypedMerriam = exact.find(
    (candidate) => candidate.source === "merriam-webster" && !candidate.partOfSpeech
  );
  const free = exact.find((candidate) => candidate.source === "dictionaryapi");
  return preferred || untypedMerriam || free || null;
}

type DictionaryEntry = {
  word?: string;
  phonetic?: string;
  phonetics?: Array<{ text?: string; audio?: string }>;
};

function absoluteAudioUrl(value: string | undefined) {
  if (!value) return null;
  if (value.startsWith("//")) return `https:${value}`;
  return value.startsWith("https://") ? value : null;
}

export function parseDictionaryEntries(
  payload: unknown,
  fallbackLemma: string,
  accent: "en-US" | "en-GB"
): DictionaryResult | null {
  if (!Array.isArray(payload) || !payload.length) return null;
  const entries = (payload as DictionaryEntry[]).filter(
    (entry) => lexicalKey(entry.word || "") === lexicalKey(fallbackLemma)
  );
  if (!entries.length) return null;
  const phonetics = entries.flatMap((entry) => entry.phonetics || []);
  const accentPattern = accent === "en-US" ? /(?:[_/-]us[_/.-]|american)/i : /(?:[_/-](?:gb|uk)[_/.-]|british)/i;
  const preferred = phonetics.find((item) => item.audio && accentPattern.test(item.audio));
  const withIpa = preferred?.text ? preferred : phonetics.find((item) => item.text);
  const ipa = withIpa?.text || entries.find((entry) => entry.phonetic)?.phonetic || "";
  return {
    lemma: entries.find((entry) => entry.word)?.word || fallbackLemma,
    ipa: ipa ? (ipa.startsWith("/") ? ipa : `/${ipa}/`) : "",
    audioUrl: absoluteAudioUrl(preferred?.audio)
  };
}

export async function lookupFreeDictionary(word: string, accent: "en-US" | "en-GB") {
  try {
    const response = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
      { signal: AbortSignal.timeout(900) }
    );
    if (!response.ok) return null;
    return parseDictionaryEntries(await response.json(), word, accent);
  } catch {
    return null;
  }
}

type MerriamPronunciation = { sound?: { audio?: string } };
type MerriamForm = { va?: string; if?: string; prs?: MerriamPronunciation[] };
type MerriamDerivedForm = {
  ure?: string;
  fl?: string;
  prs?: MerriamPronunciation[];
  ins?: MerriamForm[];
  vrs?: MerriamForm[];
};
type MerriamWebsterEntry = {
  meta?: { id?: string; stems?: string[] };
  hwi?: { hw?: string; prs?: MerriamPronunciation[] };
  ahws?: Array<{ hw?: string; prs?: MerriamPronunciation[] }>;
  vrs?: MerriamForm[];
  ins?: MerriamForm[];
  uros?: MerriamDerivedForm[];
  fl?: string;
  shortdef?: string[];
};

export function merriamWebsterAudioUrl(audio: string) {
  const subdirectory = audio.startsWith("bix")
    ? "bix"
    : audio.startsWith("gg")
      ? "gg"
      : /^[^a-z]/i.test(audio)
        ? "number"
        : audio[0].toLowerCase();
  return `https://media.merriam-webster.com/audio/prons/en/us/mp3/${subdirectory}/${audio}.mp3`;
}

function lexicalKey(value: string) {
  return cleanMerriamWebsterText(value)
    .replace(/[’‘]/g, "'")
    .replace(/\*/g, "")
    .toLowerCase()
    .replace(/[^a-z']/g, "");
}

function audioCandidates(
  form: string | undefined,
  partOfSpeech: string,
  pronunciations: MerriamPronunciation[] | undefined,
  requestedWord: string
) {
  if (!form || lexicalKey(form) !== lexicalKey(requestedWord)) return [];
  return (pronunciations || []).flatMap((pronunciation) => {
    const audio = pronunciation.sound?.audio;
    return audio
      ? [{ form: cleanMerriamWebsterText(form).replace(/\*/g, ""), partOfSpeech, audioUrl: merriamWebsterAudioUrl(audio), source: "merriam-webster" as const }]
      : [];
  });
}

export function parseMerriamWebsterPronunciations(
  payload: unknown,
  requestedWord: string
): DictionaryPronunciationCandidate[] {
  if (!Array.isArray(payload)) return [];
  const candidates: DictionaryPronunciationCandidate[] = [];
  for (const item of payload) {
    if (typeof item !== "object" || item === null) continue;
    const entry = item as MerriamWebsterEntry;
    const entryPart = entry.fl?.trim() || "";
    candidates.push(...audioCandidates(entry.hwi?.hw, entryPart, entry.hwi?.prs, requestedWord));
    for (const form of entry.ahws || []) {
      candidates.push(...audioCandidates(form.hw, entryPart, form.prs, requestedWord));
    }
    for (const form of [...(entry.ins || []), ...(entry.vrs || [])]) {
      candidates.push(...audioCandidates(form.if || form.va, entryPart, form.prs, requestedWord));
    }
    for (const derived of entry.uros || []) {
      const derivedPart = derived.fl?.trim() || "";
      candidates.push(...audioCandidates(derived.ure, derivedPart, derived.prs, requestedWord));
      for (const form of [...(derived.ins || []), ...(derived.vrs || [])]) {
        candidates.push(...audioCandidates(form.if || form.va, derivedPart, form.prs, requestedWord));
      }
    }
  }
  return candidates.filter(
    (candidate, index) => candidates.findIndex((other) =>
      other.audioUrl === candidate.audioUrl && other.partOfSpeech === candidate.partOfSpeech
    ) === index
  );
}

export function parseMerriamWebsterPronunciation(payload: unknown, requestedWord: string) {
  const candidates = parseMerriamWebsterPronunciations(payload, requestedWord);
  const candidate = candidates[0];
  return candidate ? { audioUrl: candidate.audioUrl, source: candidate.source } : null;
}

export function cleanMerriamWebsterText(value: string) {
  return value
    .replace(/\{(?:sx|d_link|a_link|i_link|et_link)\|([^|}]+)(?:\|[^}]*)?\}/g, "$1")
    .replace(/\{(?:it|sc|sup|inf|phrase|qword|wi|gloss|parahw)\}|\{\/(?:it|sc|sup|inf|phrase|qword|wi|gloss|parahw)\}/g, "")
    .replace(/\{bc\}/g, "")
    .replace(/\{[^}]+\}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseMerriamWebsterDictionary(payload: unknown, requestedWord: string) {
  if (!Array.isArray(payload)) return null;
  const normalized = lexicalKey(requestedWord);
  const entries = payload
    .filter((item): item is MerriamWebsterEntry => typeof item === "object" && item !== null)
    .sort((left, right) => score(right) - score(left));
  const definitions: DictionaryDefinitionGroup[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const headword = cleanMerriamWebsterText(entry.hwi?.hw || entry.meta?.id?.split(":")[0] || "").replace(/\*/g, "");
    const partOfSpeech = entry.fl?.trim() || "";
    const senses = (entry.shortdef || []).map(cleanMerriamWebsterText).filter(Boolean).slice(0, 3);
    const key = `${headword}:${partOfSpeech}`;
    if (!headword || !senses.length || seen.has(key)) continue;
    seen.add(key);
    definitions.push({ headword, partOfSpeech, senses });
    if (definitions.length === 3) break;
  }
  const pronunciations = parseMerriamWebsterPronunciations(payload, requestedWord);
  if (!definitions.length && !pronunciations.length) return null;
  return { headword: definitions[0]?.headword || requestedWord, definitions, pronunciations };

  function score(entry: MerriamWebsterEntry) {
    const id = lexicalKey(entry.meta?.id?.split(":")[0] || "");
    if (id === normalized) return 2;
    if (entry.meta?.stems?.some((stem) => lexicalKey(stem) === normalized)) return 1;
    return 0;
  }
}

export async function lookupMerriamWebsterDictionary(word: string, apiKey: string) {
  const response = await fetch(
    `https://www.dictionaryapi.com/api/v3/references/collegiate/json/${encodeURIComponent(word)}?key=${encodeURIComponent(apiKey)}`,
    { signal: AbortSignal.timeout(1500) }
  );
  if (!response.ok) throw new Error(`Merriam-Webster dictionary lookup failed (${response.status})`);
  return parseMerriamWebsterDictionary(await response.json(), word);
}

export async function lookupMerriamWebsterPronunciation(word: string, apiKey: string) {
  const result = await lookupMerriamWebsterDictionary(word, apiKey);
  const candidate = result?.pronunciations[0];
  return candidate ? { audioUrl: candidate.audioUrl, source: candidate.source } : null;
}
