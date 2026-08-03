import { describe, expect, it } from "vitest";
import { mergeWav, parseWav } from "../src/worker/audioTrack";

function pcmWav(sampleCount: number, sampleRate = 1000) {
  const dataSize = sampleCount * 2;
  const output = new Uint8Array(44 + dataSize);
  const view = new DataView(output.buffer);
  output.set(new TextEncoder().encode("RIFF"), 0);
  view.setUint32(4, output.byteLength - 8, true);
  output.set(new TextEncoder().encode("WAVEfmt "), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  output.set(new TextEncoder().encode("data"), 36);
  view.setUint32(40, dataSize, true);
  return output.buffer;
}

describe("article audio track", () => {
  it("merges compatible WAV files and records sentence timings", () => {
    const merged = mergeWav([parseWav(pcmWav(1000)), parseWav(pcmWav(500))]);
    expect(merged.timings).toEqual([
      { startMs: 0, endMs: 1000, durationMs: 1000 },
      { startMs: 1000, endMs: 1500, durationMs: 500 }
    ]);
    expect(parseWav(merged.bytes).data.byteLength).toBe(3000);
  });

  it("rejects incompatible WAV formats", () => {
    expect(() => mergeWav([parseWav(pcmWav(10, 1000)), parseWav(pcmWav(10, 2000))])).toThrow(
      "格式不一致"
    );
  });

  it("accepts DashScope streaming WAV size placeholders", () => {
    const wav = pcmWav(250);
    const view = new DataView(wav);
    view.setUint32(4, 0x7fffffbf, true);
    view.setUint32(40, 0x7fffff9b, true);
    expect(parseWav(wav).data.byteLength).toBe(500);
  });
});
