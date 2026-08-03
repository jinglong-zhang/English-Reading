import { describe, expect, it } from "vitest";
import { lookupCandidates } from "../src/worker/queue";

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
});
