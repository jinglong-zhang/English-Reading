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
  contentType = "application/octet-stream"
) {
  const bytes = new Uint8Array(input);
  const statements: D1PreparedStatement[] = [
    env.DB.prepare("DELETE FROM file_chunks WHERE object_key=?").bind(key),
    env.DB.prepare("DELETE FROM file_objects WHERE object_key=?").bind(key),
    env.DB.prepare(
      "INSERT INTO file_objects(object_key,content_type,size_bytes) VALUES (?,?,?)"
    ).bind(key, contentType, bytes.byteLength)
  ];
  for (let position = 0, offset = 0; offset < bytes.byteLength; position++, offset += CHUNK_SIZE) {
    const chunk = bytes.slice(offset, Math.min(offset + CHUNK_SIZE, bytes.byteLength));
    statements.push(
      env.DB.prepare("INSERT INTO file_chunks(object_key,position,data) VALUES (?,?,?)").bind(
        key,
        position,
        chunk.buffer
      )
    );
  }
  await env.DB.batch(statements);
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
