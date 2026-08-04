import { describe, expect, it } from "vitest";
import {
  isHighlightedReadingWord,
  normalizeReadingWord
} from "../src/client/readingWords";

describe("prewarmed reading word highlights", () => {
  it("matches case and curly apostrophe variants", () => {
    const highlighted = new Set(["humanity's", "self-discovery"]);
    expect(isHighlightedReadingWord("Humanity’s", highlighted)).toBe(true);
    expect(isHighlightedReadingWord("self-discovery", highlighted)).toBe(true);
  });

  it("does not highlight words without a complete sentence cache", () => {
    expect(isHighlightedReadingWord("grounded", new Set(["ground"]))).toBe(false);
    expect(normalizeReadingWord("Grounded,")).toBe("grounded");
  });
});
