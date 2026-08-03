import { describe, expect, it } from "vitest";
import { parseDictionaryEntries } from "../src/worker/dictionary";

const entries = [
  {
    word: "margin",
    phonetic: "ˈmɑːdʒɪn",
    phonetics: [
      { text: "ˈmɑːdʒɪn", audio: "//cdn.example/margin-uk.mp3" },
      { text: "ˈmɑːrdʒɪn", audio: "https://cdn.example/margin-us.mp3" }
    ]
  }
];

describe("free dictionary lookup", () => {
  it("prefers the requested accent and normalizes IPA and audio URLs", () => {
    expect(parseDictionaryEntries(entries, "margin", "en-US")).toEqual({
      lemma: "margin",
      ipa: "/ˈmɑːrdʒɪn/",
      audioUrl: "https://cdn.example/margin-us.mp3"
    });
    expect(parseDictionaryEntries(entries, "margin", "en-GB")?.audioUrl).toBe(
      "https://cdn.example/margin-uk.mp3"
    );
  });

  it("returns null for a missing entry", () => {
    expect(parseDictionaryEntries([], "missing", "en-US")).toBeNull();
  });
});
