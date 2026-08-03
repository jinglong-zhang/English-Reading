export type DictionaryResult = {
  lemma: string;
  ipa: string;
  audioUrl: string | null;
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
      { signal: AbortSignal.timeout(1800) }
    );
    if (!response.ok) return null;
    return parseDictionaryEntries(await response.json(), word, accent);
  } catch {
    return null;
  }
}
