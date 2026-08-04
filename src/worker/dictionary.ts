export type DictionaryResult = {
  lemma: string;
  ipa: string;
  audioUrl: string | null;
};

export type PronunciationSource = "merriam-webster" | "dictionaryapi";

export type PronunciationLookup = {
  audioUrl: string;
  source: PronunciationSource;
};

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
  const entries = payload as DictionaryEntry[];
  const phonetics = entries.flatMap((entry) => entry.phonetics || []);
  const accentPattern = accent === "en-US" ? /(?:[_/-]us[_/.-]|american)/i : /(?:[_/-](?:gb|uk)[_/.-]|british)/i;
  const preferred = phonetics.find((item) => item.audio && accentPattern.test(item.audio));
  const withAudio = preferred || phonetics.find((item) => item.audio);
  const withIpa = preferred || phonetics.find((item) => item.text);
  const ipa = withIpa?.text || entries.find((entry) => entry.phonetic)?.phonetic || "";
  return {
    lemma: entries.find((entry) => entry.word)?.word || fallbackLemma,
    ipa: ipa ? (ipa.startsWith("/") ? ipa : `/${ipa}/`) : "",
    audioUrl: absoluteAudioUrl(withAudio?.audio)
  };
}

export async function lookupFreeDictionary(
  word: string,
  accent: "en-US" | "en-GB"
): Promise<DictionaryResult | null> {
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

type MerriamWebsterEntry = {
  meta?: { id?: string; stems?: string[] };
  hwi?: { prs?: Array<{ sound?: { audio?: string } }> };
  vrs?: Array<{ prs?: Array<{ sound?: { audio?: string } }> }>;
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

export function parseMerriamWebsterPronunciation(
  payload: unknown,
  requestedWord: string
): PronunciationLookup | null {
  if (!Array.isArray(payload)) return null;
  const normalized = requestedWord.toLowerCase();
  const entries = payload.filter(
    (item): item is MerriamWebsterEntry => typeof item === "object" && item !== null
  );
  const ranked = entries.sort((left, right) => score(right) - score(left));
  for (const entry of ranked) {
    const pronunciations = [
      ...(entry.hwi?.prs || []),
      ...(entry.vrs || []).flatMap((variant) => variant.prs || [])
    ];
    const audio = pronunciations.find((item) => item.sound?.audio)?.sound?.audio;
    if (audio) return { audioUrl: merriamWebsterAudioUrl(audio), source: "merriam-webster" };
  }
  return null;

  function score(entry: MerriamWebsterEntry) {
    const id = entry.meta?.id?.split(":")[0].toLowerCase();
    if (id === normalized) return 2;
    if (entry.meta?.stems?.some((stem) => stem.toLowerCase() === normalized)) return 1;
    return 0;
  }
}

export async function lookupMerriamWebsterPronunciation(
  word: string,
  apiKey: string
): Promise<PronunciationLookup | null> {
  const response = await fetch(
    `https://www.dictionaryapi.com/api/v3/references/collegiate/json/${encodeURIComponent(word)}?key=${encodeURIComponent(apiKey)}`,
    { signal: AbortSignal.timeout(1500) }
  );
  if (!response.ok) throw new Error(`Merriam-Webster pronunciation lookup failed (${response.status})`);
  return parseMerriamWebsterPronunciation(await response.json(), word);
}
