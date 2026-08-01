import { describe, expect, it } from "vitest";
import { estimateArticleMicroUsd, monthStartShanghai, shanghaiDate } from "../src/worker/budget";

describe("AI budget calculations", () => {
  it("reserves speech, translation, and page overhead", () => {
    expect(estimateArticleMicroUsd(10_000, 5)).toBe(195_000);
  });

  it("uses Asia/Shanghai for ledger month boundaries", () => {
    const instant = new Date("2026-07-31T18:30:00.000Z");
    expect(shanghaiDate(instant)).toBe("2026-08-01");
    expect(monthStartShanghai(instant)).toBe("2026-07-31 16:00:00");
  });
});
