import { describe, expect, it } from "vitest";
import {
  alignNarrationTimings,
  buildNarrationInput,
  parseCosyAudioResponse,
  parseCosySse
} from "../src/worker/articleNarration";

const sentences = [
  { id: "s1", paragraphPosition: 0, sentencePosition: 0, sourceText: "Heat is rising." },
  { id: "s2", paragraphPosition: 0, sentencePosition: 1, sourceText: "Cities must adapt." },
  { id: "s3", paragraphPosition: 1, sentencePosition: 0, sourceText: "Homes need cooling." }
];

describe("whole-article narration", () => {
  it("parses a non-streaming Obsidian pronunciation response", () => {
    expect(
      parseCosyAudioResponse({
        output: { audio: { url: "http://result.aliyuncs.com/word.mp3" } },
        usage: { characters: 6 }
      })
    ).toEqual({ audioUrl: "https://result.aliyuncs.com/word.mp3", characters: 6 });
  });

  it("preserves sentence order and paragraph pauses", () => {
    const input = buildNarrationInput(sentences);
    expect(input.text).toBe("Heat is rising. Cities must adapt.\n\nHomes need cooling.");
    expect(input.ranges.map(({ id, start, end }) => ({ id, start, end }))).toEqual([
      { id: "s1", start: 0, end: 15 },
      { id: "s2", start: 16, end: 34 },
      { id: "s3", start: 36, end: 55 }
    ]);
  });

  it("maps streaming word timestamps back to individual reading sentences", () => {
    const input = buildNarrationInput(sentences.slice(0, 2));
    const lines = [
      { output: { type: "sentence-begin", original_text: "Heat is rising.", sentence: { index: 0 } } },
      {
        output: {
          type: "sentence-end",
          original_text: "Heat is rising.",
          sentence: {
            index: 0,
            words: [
              { text: "Heat", begin_index: 0, end_index: 1, begin_time: 0, end_time: 280 },
              { text: "rising", begin_index: 2, end_index: 3, begin_time: 450, end_time: 900 }
            ]
          }
        },
        usage: { characters: 15 }
      },
      {
        output: {
          type: "sentence-begin",
          original_text: "Cities must adapt.",
          sentence: { index: 1 }
        }
      },
      {
        output: {
          type: "sentence-end",
          sentence: {
            index: 1,
            words: [
              { text: "Cities", begin_index: 0, end_index: 1, begin_time: 1100, end_time: 1400 },
              { text: "adapt", begin_index: 2, end_index: 3, begin_time: 1700, end_time: 2100 }
            ]
          }
        },
        usage: { characters: 34 }
      },
      {
        output: { finish_reason: "stop", audio: { url: "https://example.aliyuncs.com/all.mp3" } },
        usage: { characters: 34 }
      }
    ].map((event) => `data:${JSON.stringify(event)}`).join("\n\n");

    const parsed = parseCosySse(lines);
    expect(parsed.audioUrl).toBe("https://example.aliyuncs.com/all.mp3");
    expect(parsed.characters).toBe(34);
    expect(alignNarrationTimings(input.text, input.ranges, parsed.events)).toEqual([
      { id: "s1", startMs: 0, endMs: 1100, durationMs: 1100 },
      { id: "s2", startMs: 1100, endMs: 2350, durationMs: 1250 }
    ]);
  });

  it("interpolates a sentence boundary inside a larger synthesis segment", () => {
    const input = buildNarrationInput(sentences.slice(0, 2));
    const events = [
      {
        originalText: input.text,
        words: [
          { text: "Heat", begin_index: 0, end_index: 1, begin_time: 0, end_time: 300 },
          { text: "unmatched", begin_index: 5, end_index: 6, begin_time: 1700, end_time: 2000 }
        ]
      }
    ];
    const timings = alignNarrationTimings(input.text, input.ranges, events);
    expect(timings[0]).toMatchObject({ id: "s1", startMs: 0, endMs: 941 });
    expect(timings[1]).toMatchObject({ id: "s2", startMs: 941, endMs: 2250 });
  });

  it("normalizes inconsistent model timestamps into a non-overlapping sequence", () => {
    const input = buildNarrationInput(sentences.slice(0, 2));
    const timings = alignNarrationTimings(input.text, input.ranges, [
      {
        originalText: "Heat is rising.",
        words: [{ text: "Heat", begin_index: 0, end_index: 1, begin_time: 0, end_time: 1000 }]
      },
      {
        originalText: "Cities must adapt.",
        words: [{ text: "Cities", begin_index: 0, end_index: 1, begin_time: 900, end_time: 1600 }]
      }
    ]);
    expect(timings[0].endMs).toBe(1000);
    expect(timings[1]).toMatchObject({ startMs: 1000, endMs: 1850 });
  });
});
