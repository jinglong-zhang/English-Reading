import { describe, expect, it } from "vitest";
import { cleanSourceChineseTitle } from "../src/worker/sourceTitle";

describe("source Chinese title", () => {
  it("keeps a verbatim Chinese headline from the imported page", () => {
    expect(cleanSourceChineseTitle("[CHINESE HEADLINE] 蜘蛛侠凭什么让全球观众疯狂？"))
      .toBe("蜘蛛侠凭什么让全球观众疯狂？");
  });

  it("rejects empty, non-Chinese and implausibly long model output", () => {
    expect(cleanSourceChineseTitle("")).toBe("");
    expect(cleanSourceChineseTitle("With Great Power Comes a $927 Million Debut")).toBe("");
    expect(cleanSourceChineseTitle("中".repeat(101))).toBe("");
  });
});
