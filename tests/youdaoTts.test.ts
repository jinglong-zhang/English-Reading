import { describe, expect, it } from "vitest";
import { createYoudaoTtsForm } from "../src/worker/youdaoTts";

describe("Youdao dictionary pronunciation", () => {
  it("creates a deterministic v3 request for the American dictionary voice", async () => {
    const form = await createYoudaoTtsForm(
      "audiences",
      "application-id",
      "application-secret",
      "en-US",
      "fixed-salt",
      "1785900000"
    );
    expect(form.get("q")).toBe("audiences");
    expect(form.get("voiceName")).toBe("youxiaodao");
    expect(form.get("signType")).toBe("v3");
    expect(form.get("sign")).toMatch(/^[a-f0-9]{64}$/);
  });

  it("uses the British dictionary voice for British settings", async () => {
    const form = await createYoudaoTtsForm(
      "fans",
      "application-id",
      "application-secret",
      "en-GB",
      "fixed-salt",
      "1785900000"
    );
    expect(form.get("voiceName")).toBe("youyingying");
  });
});
