import { describe, expect, it } from "vitest";
import {
  alignNarrationTimings,
  buildNarrationInput,
  parseCosySse
} from "../src/worker/articleNarration";

const sentences = [
  { id: "s1", paragraphPosition: 0, sentencePosition: 0, sourceText: "Heat is rising." },
  { id: "s2", paragraphPosition: 0, sentencePosition: 1, sourceText: "Cities must adapt." },
  { id: "s3", paragraphPosition: 1, sentencePosition: 0, sourceText: "Homes need cooling." }
];

describe("whole-article narration", () => {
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
      { id: "s1", startMs: 0, endMs: 1000, durationMs: 1000 },
      { id: "s2", startMs: 1000, endMs: 2350, durationMs: 1350 }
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
    expect(timings[0]).toMatchObject({ id: "s1", startMs: 0, endMs: 912 });
    expect(timings[1]).toMatchObject({ id: "s2", startMs: 912, endMs: 2250 });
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
    expect(timings[0].endMs).toBe(950);
    expect(timings[1]).toMatchObject({ startMs: 950, endMs: 1850 });
  });

  it("matches words despite capitalization and smart punctuation differences", () => {
    const special = [
      { id: "a", paragraphPosition: 0, sentencePosition: 0, sourceText: "Keep it human: You’ll adapt—quickly." },
      { id: "b", paragraphPosition: 0, sentencePosition: 1, sourceText: "Tomorrow is easier." }
    ];
    const input = buildNarrationInput(special);
    const timings = alignNarrationTimings(input.text, input.ranges, [{
      originalText: "KEEP IT HUMAN: YOU'LL ADAPT-QUICKLY. Tomorrow is easier.",
      words: [
        { text: "KEEP", begin_index: 0, end_index: 1, begin_time: 0, end_time: 300 },
        { text: "quickly", begin_index: 0, end_index: 1, begin_time: 1700, end_time: 2200 },
        { text: "Tomorrow", begin_index: 0, end_index: 1, begin_time: 2400, end_time: 2800 },
        { text: "easier", begin_index: 0, end_index: 1, begin_time: 3300, end_time: 3800 }
      ]
    }]);
    expect(timings[0].endMs).toBe(timings[1].startMs);
    expect(timings[0].durationMs).toBeGreaterThan(1500);
    expect(timings[1].durationMs).toBeGreaterThan(1000);
  });

  it("rejects a clearly truncated long-sentence timestamp", () => {
    const long = [{
      id: "long", paragraphPosition: 0, sentencePosition: 0,
      sourceText: "This deliberately long sentence contains enough spoken characters to expose a badly truncated timestamp result."
    }];
    const input = buildNarrationInput(long);
    expect(() => alignNarrationTimings(input.text, input.ranges, [{
      originalText: input.text,
      words: [
        { text: "This", begin_index: 0, end_index: 1, begin_time: 0, end_time: 200 },
        { text: "result", begin_index: 0, end_index: 1, begin_time: 600, end_time: 800 }
      ]
    }])).toThrow("明显不完整");
  });

  it("preserves a playable interval for a short heading between overlapping timestamps", () => {
    const headings = [
      { id: "before", paragraphPosition: 0, sentencePosition: 0, sourceText: "Treat it as non-negotiable brain training." },
      { id: "number", paragraphPosition: 1, sentencePosition: 0, sourceText: "4." },
      { id: "heading", paragraphPosition: 1, sentencePosition: 1, sourceText: "Eat in a Way That Supports Steady Energy" },
      { id: "after", paragraphPosition: 2, sentencePosition: 0, sourceText: "Your brain runs on what you feed it." }
    ];
    const input = buildNarrationInput(headings);
    const events = headings.map((sentence, index) => ({
      originalText: sentence.sourceText,
      words: [
        { text: sentence.sourceText.split(/\s/)[0], begin_index: 0, end_index: 1, begin_time: [0, 6800, 6900, 7000][index], end_time: [7000, 7000, 7100, 9000][index] }
      ]
    }));
    const timings = alignNarrationTimings(input.text, input.ranges, events);
    const heading = timings.find((timing) => timing.id === "heading")!;
    expect(heading.durationMs).toBeGreaterThanOrEqual(594);
    expect(timings.every((timing, index) => !index || timing.startMs === timings[index - 1].endMs)).toBe(true);
  });
});
