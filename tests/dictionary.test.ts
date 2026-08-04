import { describe, expect, it } from "vitest";
import {
  merriamWebsterAudioUrl,
  parseDictionaryEntries,
  parseMerriamWebsterPronunciation
} from "../src/worker/dictionary";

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

describe("Merriam-Webster pronunciation", () => {
  it("selects the exact entry and builds its official audio URL", () => {
    const result = parseMerriamWebsterPronunciation(
      [
        "still",
        {
          meta: { id: "stillness", stems: ["stillness", "stillnesses"] },
          hwi: { prs: [{ sound: { audio: "stilln02" } }] }
        }
      ],
      "stillness"
    );
    expect(result).toEqual({
      audioUrl: "https://media.merriam-webster.com/audio/prons/en/us/mp3/s/stilln02.mp3",
      source: "merriam-webster"
    });
  });

  it("supports every documented audio subdirectory rule", () => {
    expect(merriamWebsterAudioUrl("bixword")).toContain("/bix/bixword.mp3");
    expect(merriamWebsterAudioUrl("ggword")).toContain("/gg/ggword.mp3");
    expect(merriamWebsterAudioUrl("3d000001")).toContain("/number/3d000001.mp3");
    expect(merriamWebsterAudioUrl("apple001")).toContain("/a/apple001.mp3");
  });
});
