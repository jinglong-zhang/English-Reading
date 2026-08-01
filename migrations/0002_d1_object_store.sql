CREATE TABLE IF NOT EXISTS file_objects (
  object_key TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS file_chunks (
  object_key TEXT NOT NULL,
  position INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (object_key, position),
  FOREIGN KEY (object_key) REFERENCES file_objects(object_key) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_file_chunks_object ON file_chunks(object_key, position);
