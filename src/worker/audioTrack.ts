import type { Env } from "./env";
import { getObject, putObject } from "./objectStore";

type WavPart = {
  format: Uint8Array;
  data: Uint8Array;
  byteRate: number;
};

function ascii(bytes: Uint8Array, offset: number, length: number) {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

export function parseWav(buffer: ArrayBuffer): WavPart {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (bytes.byteLength < 44 || ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WAVE") {
    throw new Error("语音文件不是可合并的 WAV 格式");
  }
  let format: Uint8Array | null = null;
  let data: Uint8Array | null = null;
  let byteRate = 0;
  for (let offset = 12; offset + 8 <= bytes.byteLength; ) {
    const id = ascii(bytes, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    let end = start + size;
    // DashScope returns streaming-style WAV headers whose RIFF/data sizes are
    // placeholders near 0x7fffffff. For the final downloaded file, the data
    // chunk simply extends to the actual end of the response.
    if (end > bytes.byteLength && id === "data") end = bytes.byteLength;
    if (end > bytes.byteLength) throw new Error("WAV 数据块不完整");
    if (id === "fmt ") {
      format = bytes.slice(start, end);
      if (format.byteLength < 16) throw new Error("WAV 格式信息不完整");
      byteRate = new DataView(format.buffer).getUint32(8, true);
    }
    if (id === "data") data = bytes.subarray(start, end);
    offset = end + ((end - start) % 2);
  }
  if (!format || !data || !byteRate) throw new Error("WAV 缺少格式或音频数据");
  return { format, data, byteRate };
}

function sameBytes(left: Uint8Array, right: Uint8Array) {
  return left.byteLength === right.byteLength && left.every((value, index) => value === right[index]);
}

export function mergeWav(parts: WavPart[]) {
  if (!parts.length) throw new Error("没有可合并的语音");
  const format = parts[0].format;
  const byteRate = parts[0].byteRate;
  if (parts.some((part) => part.byteRate !== byteRate || !sameBytes(part.format, format))) {
    throw new Error("句子音频格式不一致，无法生成连续音轨");
  }
  const formatPadding = format.byteLength % 2;
  const dataSize = parts.reduce((total, part) => total + part.data.byteLength, 0);
  const dataOffset = 12 + 8 + format.byteLength + formatPadding + 8;
  const output = new Uint8Array(dataOffset + dataSize);
  const view = new DataView(output.buffer);
  output.set(new TextEncoder().encode("RIFF"), 0);
  view.setUint32(4, output.byteLength - 8, true);
  output.set(new TextEncoder().encode("WAVEfmt "), 8);
  view.setUint32(16, format.byteLength, true);
  output.set(format, 20);
  const dataHeader = 20 + format.byteLength + formatPadding;
  output.set(new TextEncoder().encode("data"), dataHeader);
  view.setUint32(dataHeader + 4, dataSize, true);
  let offset = dataOffset;
  const timings: Array<{ startMs: number; endMs: number; durationMs: number }> = [];
  let elapsedBytes = 0;
  for (const part of parts) {
    const startMs = Math.round((elapsedBytes / byteRate) * 1000);
    output.set(part.data, offset);
    offset += part.data.byteLength;
    elapsedBytes += part.data.byteLength;
    const endMs = Math.round((elapsedBytes / byteRate) * 1000);
    timings.push({ startMs, endMs, durationMs: endMs - startMs });
  }
  return { bytes: output.buffer, timings };
}

export async function buildArticleAudioTrack(env: Env, articleId: string, ownerEmail: string) {
  const sentences = await env.DB.prepare(
    `SELECT s.id,s.audio_r2_key AS audioKey
     FROM sentences s JOIN paragraphs p ON p.id=s.paragraph_id
     WHERE s.article_id=? AND s.audio_status='ready'
     ORDER BY p.position,s.position`
  )
    .bind(articleId)
    .all<{ id: string; audioKey: string | null }>();
  if (!sentences.results.length || sentences.results.some((sentence) => !sentence.audioKey)) {
    throw new Error("句子音频尚未全部准备完成");
  }
  const parts: WavPart[] = [];
  for (const sentence of sentences.results) {
    const object = await getObject(env, sentence.audioKey!);
    if (!object) throw new Error("句子音频文件不存在");
    parts.push(parseWav(object.body));
  }
  const merged = mergeWav(parts);
  const key = `audio-track/${ownerEmail}/${articleId}.wav`;
  await putObject(env, key, merged.bytes, "audio/wav", true);
  for (let index = 0; index < sentences.results.length; index += 40) {
    await env.DB.batch(
      sentences.results.slice(index, index + 40).map((sentence, groupIndex) => {
        const timing = merged.timings[index + groupIndex];
        return env.DB.prepare(
          "UPDATE sentences SET audio_start_ms=?,audio_end_ms=?,duration_ms=? WHERE id=?"
        ).bind(timing.startMs, timing.endMs, timing.durationMs, sentence.id);
      })
    );
  }
  await env.DB.prepare(
    "UPDATE articles SET audio_track_key=?,updated_at=CURRENT_TIMESTAMP WHERE id=?"
  )
    .bind(key, articleId)
    .run();
  return key;
}
