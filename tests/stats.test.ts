import { describe, expect, it } from "vitest";
import { computeStreak } from "../src/worker/stats";

describe("check-in streak", () => {
  it("counts through today", () => {
    expect(computeStreak(["2026-07-29", "2026-07-30", "2026-07-31"], "2026-07-31")).toBe(3);
  });

  it("keeps yesterday's streak before today's check-in", () => {
    expect(computeStreak(["2026-07-29", "2026-07-30"], "2026-07-31")).toBe(2);
  });

  it("stops at the first missing day", () => {
    expect(computeStreak(["2026-07-27", "2026-07-29", "2026-07-30"], "2026-07-31")).toBe(2);
  });
});
