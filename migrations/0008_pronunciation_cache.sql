CREATE TABLE IF NOT EXISTS pronunciation_cache (
  id TEXT PRIMARY KEY,
  normalized_word TEXT NOT NULL,
  accent TEXT NOT NULL CHECK (accent IN ('en-US','en-GB')),
  status TEXT NOT NULL CHECK (status IN ('ready','missing')),
  source TEXT CHECK (source IN ('merriam-webster','dictionaryapi')),
  audio_url TEXT,
  checked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(normalized_word, accent)
);

CREATE INDEX IF NOT EXISTS pronunciation_cache_word_idx
  ON pronunciation_cache(normalized_word, accent);
