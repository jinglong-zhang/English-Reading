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

  it("continues from an imported historical streak", () => {
    const baseline = { date: "2026-08-12", count: 67 };
    expect(computeStreak(["2026-08-12"], "2026-08-13", baseline)).toBe(67);
    expect(computeStreak(["2026-08-12", "2026-08-13"], "2026-08-13", baseline)).toBe(68);
  });

  it("resets normally after a missed day beyond the baseline", () => {
    const baseline = { date: "2026-08-12", count: 67 };
    expect(computeStreak(["2026-08-12"], "2026-08-14", baseline)).toBe(0);
    expect(computeStreak(["2026-08-12", "2026-08-14"], "2026-08-14", baseline)).toBe(1);
  });
});
