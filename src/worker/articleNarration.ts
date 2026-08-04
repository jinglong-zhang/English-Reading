import type { Env } from "./env";
import { putObject } from "./objectStore";

export type NarrationSentence = {
  id: string;
  paragraphPosition: number;
  sentencePosition: number;
  sourceText: string;
};

type SentenceRange = NarrationSentence & { start: number; end: number };
type WordTiming = {
  text?: string;
  begin_index: number;
  end_index: number;
  begin_time: number;
  end_time: number;
};
type SentenceEvent = { originalText: string; words: WordTiming[] };

export function buildNarrationInput(sentences: NarrationSentence[]) {
  let text = "";
  let previousParagraph: number | null = null;
  const ranges: SentenceRange[] = [];
  for (const sentence of sentences) {
    if (text) text += sentence.paragraphPosition === previousParagraph ? " " : "\n\n";
    const start = text.length;
    text += sentence.sourceText;
    ranges.push({ ...sentence, start, end: text.length });
    previousParagraph = sentence.paragraphPosition;
  }
  return { text, ranges };
}

export function parseCosySse(body: string) {
  const events: SentenceEvent[] = [];
  const sentenceTexts = new Map<number, string>();
  let audioUrl = "";
  let characters = 0;
  for (const line of body.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    const payload = JSON.parse(data) as any;
    const output = payload?.output;
    characters = Math.max(characters, Number(payload?.usage?.characters || 0));
    const sentenceIndex = Number(output?.sentence?.index);
    if (
      output?.type === "sentence-begin" &&
      Number.isFinite(sentenceIndex) &&
      typeof output.original_text === "string"
    ) {
      sentenceTexts.set(sentenceIndex, output.original_text);
    }
    if (output?.type === "sentence-end") {
      const originalText =
        typeof output.original_text === "string"
          ? output.original_text
          : sentenceTexts.get(sentenceIndex);
      if (!originalText) continue;
      events.push({
        originalText,
        words: Array.isArray(output.sentence?.words) ? output.sentence.words : []
      });
    }
    if (typeof output?.audio?.url === "string") audioUrl = output.audio.url;
  }
  if (!audioUrl) throw new Error("全文朗读没有返回完整音频地址");
  if (!events.length) throw new Error("全文朗读没有返回句词时间戳");
  return { events, audioUrl, characters };
}

function normalizedWithMap(value: string) {
  let normalized = "";
  const map: number[] = [];
  let inWhitespace = false;
  for (let index = 0; index < value.length; index++) {
    const original = value[index];
    const character = /[’‘]/.test(original)
      ? "'"
      : /[“”]/.test(original)
        ? '"'
        : /[‐‑‒–—―]/.test(original)
          ? "-"
          : original.toLowerCase();
    if (/\s/.test(character)) {
      if (inWhitespace) continue;
      normalized += " ";
      map.push(index);
      inWhitespace = true;
    } else {
      normalized += character;
      map.push(index);
      inWhitespace = false;
    }
  }
  return { normalized, map };
}

export function alignNarrationTimings(
  text: string,
  ranges: SentenceRange[],
  events: SentenceEvent[]
) {
  const globalWords: Array<{ start: number; end: number; startMs: number; endMs: number }> = [];
  const eventSpans: Array<{
    start: number;
    end: number;
    startMs: number;
    endMs: number;
  }> = [];
  const normalizedInput = normalizedWithMap(text);
  let normalizedCursor = 0;
  for (const event of events) {
    const normalizedEventData = normalizedWithMap(event.originalText);
    const normalizedEvent = normalizedEventData.normalized;
    const foundEvent = normalizedInput.normalized.indexOf(normalizedEvent, normalizedCursor);
    if (foundEvent < 0) throw new Error(`无法定位朗读片段：${event.originalText.slice(0, 60)}`);
    const eventStart = normalizedInput.map[foundEvent];
    const eventEndMap = normalizedInput.map[foundEvent + normalizedEvent.length - 1];
    const eventEnd = (eventEndMap ?? eventStart) + 1;
    normalizedCursor = foundEvent + normalizedEvent.length;
    let normalizedWordCursor = 0;
    const eventWordTimes: Array<{ startMs: number; endMs: number }> = [];
    for (const word of event.words) {
      const beginIndex = Number(word.begin_index);
      const endIndex = Number(word.end_index);
      const beginTime = Number(word.begin_time);
      const endTime = Number(word.end_time);
      if (![beginIndex, endIndex, beginTime, endTime].every(Number.isFinite)) continue;
      if (endTime <= beginTime) continue;
      eventWordTimes.push({ startMs: beginTime, endMs: endTime });
      let localStart = -1;
      let localEnd = -1;
      const normalizedWord = normalizedWithMap(word.text?.trim() || "").normalized;
      if (normalizedWord) {
        const found = normalizedEvent.indexOf(normalizedWord, normalizedWordCursor);
        if (found >= 0) {
          localStart = normalizedEventData.map[found];
          localEnd = (normalizedEventData.map[found + normalizedWord.length - 1] ?? localStart) + 1;
          normalizedWordCursor = found + normalizedWord.length;
        }
      }
      if (localStart < 0 && endIndex > beginIndex && beginIndex >= 0 && endIndex <= event.originalText.length) {
        const indexedText = event.originalText.slice(beginIndex, endIndex);
        if (!normalizedWord || normalizedWithMap(indexedText).normalized === normalizedWord) {
          localStart = beginIndex;
          localEnd = endIndex;
        }
      }
      if (localStart < 0) continue;
      globalWords.push({
        start: eventStart + localStart,
        end: eventStart + localEnd,
        startMs: beginTime,
        endMs: endTime
      });
    }
    if (eventWordTimes.length) {
      eventSpans.push({
        start: eventStart,
        end: eventEnd,
        startMs: eventWordTimes[0].startMs,
        endMs: eventWordTimes[eventWordTimes.length - 1].endMs
      });
    }
  }
  const fullSpan = eventSpans.length
    ? {
        start: 0,
        end: text.length,
        startMs: eventSpans[0].startMs,
        endMs: eventSpans[eventSpans.length - 1].endMs
      }
    : null;
  const timings = ranges.map((range) => {
    const words = globalWords.filter((word) => word.end > range.start && word.start < range.end);
    const coverageMargin = Math.max(12, Math.round((range.end - range.start) * 0.2));
    const coversEdges = words.length > 1 &&
      words[0].start <= range.start + coverageMargin &&
      words[words.length - 1].end >= range.end - coverageMargin;
    if (coversEdges) return { id: range.id, startMs: words[0].startMs, endMs: words[words.length - 1].endMs };
    const span = eventSpans.find((event) => event.end > range.start && event.start < range.end) || fullSpan;
    if (!span) throw new Error(`第 ${range.sentencePosition + 1} 句缺少朗读时间戳`);
    const characterDuration = Math.max(1, span.end - span.start);
    const audioDuration = Math.max(0, span.endMs - span.startMs);
    const startRatio = Math.max(0, range.start - span.start) / characterDuration;
    const endRatio = (Math.min(span.end, range.end) - span.start) / characterDuration;
    return {
      id: range.id,
      startMs: Math.round(span.startMs + audioDuration * startRatio),
      endMs: Math.round(span.startMs + audioDuration * endRatio)
    };
  });
  const minimumDuration = (index: number) => {
    const spokenCharacters = ranges[index].sourceText.replace(/[^a-z0-9]/gi, "").length;
    return Math.max(1, spokenCharacters * 18);
  };
  for (let index = 1; index < timings.length; index++) {
    const previous = timings[index - 1];
    const current = timings[index];
    const midpoint = Math.round((previous.endMs + current.startMs) / 2);
    const lowerBound = previous.startMs + minimumDuration(index - 1);
    const upperBound = current.endMs - minimumDuration(index);
    const boundary = upperBound >= lowerBound
      ? Math.min(upperBound, Math.max(lowerBound, midpoint))
      : lowerBound;
    previous.endMs = boundary;
    current.startMs = boundary;
    current.endMs = Math.max(current.endMs, current.startMs + minimumDuration(index));
  }
  if (timings.length) timings[timings.length - 1].endMs += 250;
  const completed = timings.map((timing) => ({
    ...timing,
    durationMs: Math.max(0, timing.endMs - timing.startMs)
  }));
  for (let index = 0; index < completed.length; index++) {
    const spokenCharacters = ranges[index].sourceText.replace(/[^a-z0-9]/gi, "").length;
    if (spokenCharacters >= 12 && completed[index].durationMs < spokenCharacters * 18) {
      throw new Error(`第 ${ranges[index].sentencePosition + 1} 句朗读时间戳明显不完整`);
    }
    if (index && completed[index].startMs !== completed[index - 1].endMs) {
      throw new Error("朗读时间轴不连续");
    }
  }
  return completed;
}

async function responseError(response: Response) {
  const detail = await response.text().catch(() => "");
  return detail.slice(0, 500) || response.statusText;
}

function validatedCosyAudioUrl(value: unknown) {
  if (typeof value !== "string") throw new Error("Obsidian 没有返回音频地址");
  const audioUrl = new URL(value);
  if (audioUrl.protocol === "http:") audioUrl.protocol = "https:";
  if (!audioUrl.hostname.endsWith("aliyuncs.com")) throw new Error("Obsidian 音频地址无效");
  return audioUrl;
}

export async function createArticleNarration(
  env: Env,
  articleId: string,
  ownerEmail: string,
  revision: number,
  sentences: NarrationSentence[]
) {
  if (!env.BAILIAN_COSY_VOICE_US) throw new Error("全文朗读音色尚未配置");
  const input = buildNarrationInput(sentences);
  const response = await fetch(
    env.BAILIAN_COSY_TTS_ENDPOINT ||
      "https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.BAILIAN_API_KEY}`,
        "Content-Type": "application/json",
        "X-DashScope-SSE": "enable"
      },
      body: JSON.stringify({
        model: env.BAILIAN_COSY_TTS_MODEL || "cosyvoice-v3.5-plus",
        input: {
          text: input.text,
          voice: env.BAILIAN_COSY_VOICE_US,
          format: "mp3",
          sample_rate: 24000,
          language_hints: ["en"],
          instruction:
            "Read fluent magazine prose in a calm, natural, restrained, conversational style.",
          word_timestamp_enabled: true,
          seed: 27183
        }
      })
    }
  );
  if (!response.ok) {
    throw new Error(`百炼全文朗读失败 (${response.status}): ${await responseError(response)}`);
  }
  const parsed = parseCosySse(await response.text());
  const timings = alignNarrationTimings(input.text, input.ranges, parsed.events);
  const audioUrl = validatedCosyAudioUrl(parsed.audioUrl);
  const audioResponse = await fetch(audioUrl.toString());
  if (!audioResponse.ok) {
    throw new Error(`下载全文朗读失败 (${audioResponse.status})`);
  }
  const bytes = await audioResponse.arrayBuffer();
  if (bytes.byteLength < 1024) throw new Error("全文朗读音频内容不完整");
  const key = `audio-track/${ownerEmail}/${articleId}-r${revision}.mp3`;
  await putObject(env, key, bytes, "audio/mpeg", true);
  return {
    key,
    timings,
    characters: parsed.characters || input.text.length,
    size: bytes.byteLength
  };
}
