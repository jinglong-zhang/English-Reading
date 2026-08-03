import type { Env } from "./env";

const CHUNK_SIZE = 512 * 1024;

export type StoredObject = {
  body: ArrayBuffer;
  contentType: string;
  size: number;
};

export async function putObject(
  env: Env,
  key: string,
  input: ArrayBuffer,
  contentType = "application/octet-stream",
  resume = false
) {
  const bytes = new Uint8Array(input);
  let startPosition = 0;
  if (resume) {
    const existing = await env.DB.prepare(
      `SELECT o.content_type AS contentType,o.size_bytes AS size,
              COUNT(c.position) AS chunkCount,MAX(c.position) AS maxPosition
       FROM file_objects o LEFT JOIN file_chunks c ON c.object_key=o.object_key
       WHERE o.object_key=? GROUP BY o.object_key`
    )
      .bind(key)
      .first<{ contentType: string; size: number; chunkCount: number; maxPosition: number | null }>();
    if (
      existing &&
      existing.contentType === contentType &&
      existing.size === bytes.byteLength &&
      existing.chunkCount === (existing.maxPosition ?? -1) + 1
    ) {
      startPosition = existing.chunkCount;
    }
  }
  if (startPosition === 0) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM file_chunks WHERE object_key=?").bind(key),
      env.DB.prepare("DELETE FROM file_objects WHERE object_key=?").bind(key),
      env.DB.prepare(
        "INSERT INTO file_objects(object_key,content_type,size_bytes) VALUES (?,?,?)"
      ).bind(key, contentType, bytes.byteLength)
    ]);
  }
  for (
    let position = startPosition, offset = startPosition * CHUNK_SIZE;
    offset < bytes.byteLength;
    position++, offset += CHUNK_SIZE
  ) {
    const chunk = bytes.slice(offset, Math.min(offset + CHUNK_SIZE, bytes.byteLength));
    // Blob arguments can be unexpectedly coalesced by the D1 batch RPC. Write
    // each 512 KiB chunk independently to stay safely below its 32 MiB limit.
    await env.DB.prepare("INSERT INTO file_chunks(object_key,position,data) VALUES (?,?,?)")
      .bind(
        key,
        position,
        chunk.buffer
      )
      .run();
  }
}

export async function getObject(env: Env, key: string): Promise<StoredObject | null> {
  const metadata = await env.DB.prepare(
    "SELECT content_type AS contentType,size_bytes AS size FROM file_objects WHERE object_key=?"
  )
    .bind(key)
    .first<{ contentType: string; size: number }>();
  if (!metadata) return null;
  const chunks = await env.DB.prepare(
    "SELECT data FROM file_chunks WHERE object_key=? ORDER BY position"
  )
    .bind(key)
    .all<{ data: ArrayBuffer }>();
  const output = new Uint8Array(Number(metadata.size));
  let offset = 0;
  for (const row of chunks.results) {
    const chunk = new Uint8Array(row.data);
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  if (offset !== output.byteLength) throw new Error("文件数据不完整");
  return { body: output.buffer, contentType: metadata.contentType, size: output.byteLength };
}

export async function getObjectRange(env: Env, key: string, start: number, end: number) {
  const metadata = await env.DB.prepare(
    "SELECT content_type AS contentType,size_bytes AS size FROM file_objects WHERE object_key=?"
  )
    .bind(key)
    .first<{ contentType: string; size: number }>();
  if (!metadata) return null;
  const first = Math.max(0, Math.min(start, metadata.size - 1));
  const last = Math.max(first, Math.min(end, metadata.size - 1));
  const firstChunk = Math.floor(first / CHUNK_SIZE);
  const lastChunk = Math.floor(last / CHUNK_SIZE);
  const chunks = await env.DB.prepare(
    "SELECT position,data FROM file_chunks WHERE object_key=? AND position BETWEEN ? AND ? ORDER BY position"
  )
    .bind(key, firstChunk, lastChunk)
    .all<{ position: number; data: ArrayBuffer }>();
  const output = new Uint8Array(last - first + 1);
  for (const row of chunks.results) {
    const chunk = new Uint8Array(row.data);
    const chunkStart = row.position * CHUNK_SIZE;
    const copyStart = Math.max(first, chunkStart);
    const copyEnd = Math.min(last + 1, chunkStart + chunk.byteLength);
    output.set(chunk.subarray(copyStart - chunkStart, copyEnd - chunkStart), copyStart - first);
  }
  return {
    body: output.buffer,
    contentType: metadata.contentType,
    size: metadata.size,
    start: first,
    end: last
  };
}

export async function deleteObjects(env: Env, keys: string[]) {
  for (let index = 0; index < keys.length; index += 40) {
    const group = keys.slice(index, index + 40);
    const placeholders = group.map(() => "?").join(",");
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM file_chunks WHERE object_key IN (${placeholders})`).bind(...group),
      env.DB.prepare(`DELETE FROM file_objects WHERE object_key IN (${placeholders})`).bind(...group)
    ]);
  }
}
