import { describe, expect, it } from "vitest";
import {
  merriamWebsterAudioUrl,
  parseMerriamWebsterDictionary,
  parseDictionaryEntries,
  parseMerriamWebsterPronunciation,
  parseMerriamWebsterPronunciations,
  selectDictionaryPronunciation,
  selectDictionaryDefinitions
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

  it("does not accept an unlabelled fallback recording", () => {
    expect(parseDictionaryEntries([{
      word: "aura",
      phonetics: [{ text: "ɔːrə", audio: "https://cdn.example/aura.mp3" }]
    }], "aura", "en-US")?.audioUrl).toBeNull();
  });
});

describe("Merriam-Webster pronunciation", () => {
  it("selects the exact entry and builds its official audio URL", () => {
    const result = parseMerriamWebsterPronunciation(
      [
        "still",
        {
          meta: { id: "stillness", stems: ["stillness", "stillnesses"] },
          hwi: { hw: "still*ness", prs: [{ sound: { audio: "stilln02" } }] },
          fl: "noun",
          shortdef: ["the quality or state of being still"]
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

  it("uses an exact derived noun recording instead of the parent verb", () => {
    const payload = [{
      meta: { id: "prioritize", stems: ["prioritize", "prioritization"] },
      hwi: { hw: "pri*or*i*tize", prs: [{ sound: { audio: "priori01" } }] },
      fl: "verb",
      shortdef: ["to list or rate in order of priority"],
      uros: [{
        ure: "pri*or*i*ti*za*tion",
        fl: "noun",
        prs: [{ sound: { audio: "priori02" } }]
      }]
    }];
    const candidates = parseMerriamWebsterPronunciations(payload, "prioritization");
    expect(candidates).toHaveLength(1);
    expect(selectDictionaryPronunciation(candidates, "prioritization", "noun")?.audioUrl)
      .toContain("/p/priori02.mp3");
    expect(parseMerriamWebsterPronunciation(payload, "prioritization")?.audioUrl)
      .not.toContain("priori01");
  });

  it("does not borrow a parent recording when an exact inflection has none", () => {
    const payload = [{
      meta: { id: "ground", stems: ["ground", "grounded"] },
      hwi: { hw: "ground", prs: [{ sound: { audio: "ground01" } }] },
      fl: "verb",
      ins: [{ if: "grounded" }]
    }];
    expect(parseMerriamWebsterPronunciations(payload, "grounded")).toEqual([]);
  });

  it("parses at most three entries and three cleaned short definitions per entry", () => {
    const payload = Array.from({ length: 4 }, (_, index) => ({
      meta: { id: index ? `ground:${index + 1}` : "ground", stems: ["ground", "grounded"] },
      hwi: { hw: "ground" },
      fl: index === 0 ? "noun" : index === 1 ? "verb" : `type-${index}`,
      shortdef: [
        "{bc}the surface of the earth",
        "{sx|soil||} especially when cultivated",
        "a basis for belief",
        "this fourth definition must not be returned"
      ]
    }));
    expect(parseMerriamWebsterDictionary(payload, "ground")?.definitions).toEqual([
      {
        headword: "ground",
        partOfSpeech: "noun",
        senses: ["the surface of the earth", "soil especially when cultivated", "a basis for belief"]
      },
      {
        headword: "ground",
        partOfSpeech: "verb",
        senses: ["the surface of the earth", "soil especially when cultivated", "a basis for belief"]
      },
      {
        headword: "ground",
        partOfSpeech: "type-2",
        senses: ["the surface of the earth", "soil especially when cultivated", "a basis for belief"]
      }
    ]);
  });

  it("keeps grounded for adjective use and falls back to ground for verb use", () => {
    const grounded = [
      {
        headword: "grounded",
        partOfSpeech: "adjective",
        senses: ["mentally and emotionally stable"]
      }
    ];
    const ground = [
      {
        headword: "ground",
        partOfSpeech: "verb",
        senses: ["to restrict to the ground", "to bring to or place on the ground"]
      }
    ];
    expect(selectDictionaryDefinitions(grounded, ground, "adjective")[0].headword).toBe("grounded");
    expect(selectDictionaryDefinitions(grounded, ground, "verb")[0].headword).toBe("ground");
  });

  it("hides definitions with the wrong part of speech", () => {
    const prioritize = [{ headword: "prioritize", partOfSpeech: "verb", senses: ["to rank"] }];
    expect(selectDictionaryDefinitions(prioritize, [], "noun")).toEqual([]);
  });
});
