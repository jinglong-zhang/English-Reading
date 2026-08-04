import { describe, expect, it } from "vitest";
import {
  acceptSelectedWords,
  groupGlossaryCandidates,
  lookupCandidates
} from "../src/worker/queue";

describe("article glossary prewarming", () => {
  it("keeps useful words while excluding common reading words", () => {
    expect(lookupCandidates("They focused heavily on emissions and humanity’s future.")).toEqual([
      "focused",
      "heavily",
      "emissions",
      "humanity's",
      "future"
    ]);
  });

  it("deduplicates candidates within one sentence", () => {
    expect(lookupCandidates("Climate policy shapes climate spending.")).toEqual([
      "climate",
      "policy",
      "shapes",
      "spending"
    ]);
  });

  it("removes contractions and obvious mid-sentence proper names before AI selection", () => {
    expect(lookupCandidates("Climate researcher Carl can't explain London's microclimate.")).toEqual([
      "climate",
      "researcher",
      "explain",
      "microclimate"
    ]);
  });

  it("groups every occurrence while keeping only two selection contexts", () => {
    const grouped = groupGlossaryCandidates([
      { id: "s1", sourceText: "Mitigation remains difficult.", translationZh: "缓解仍然困难。" },
      { id: "s2", sourceText: "Mitigation requires investment.", translationZh: "缓解需要投入。" },
      { id: "s3", sourceText: "Mitigation can reduce harm.", translationZh: "缓解可以减少损害。" }
    ]);
    expect(grouped.get("mitigation")?.contexts).toHaveLength(2);
    expect(grouped.get("mitigation")?.occurrences).toHaveLength(3);
  });

  it("accepts only supplied unique words and enforces the prewarm limit", () => {
    const rows = Array.from({ length: 125 }, (_, index) => ({
      id: `s${index}`,
      sourceText: `Context contains vocabularyword${String.fromCharCode(97 + Math.floor(index / 26))}${String.fromCharCode(97 + (index % 26))}.`,
      translationZh: "语境"
    }));
    const candidates = groupGlossaryCandidates(rows);
    const proposed = [...candidates.keys(), "invented", ...candidates.keys()];
    const accepted = acceptSelectedWords(candidates, proposed);
    expect(accepted).toHaveLength(120);
    expect(new Set(accepted).size).toBe(120);
    expect(accepted).not.toContain("invented");
  });
});
