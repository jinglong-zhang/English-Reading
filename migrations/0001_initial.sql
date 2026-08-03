PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  email TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS settings (
  owner_email TEXT PRIMARY KEY REFERENCES users(email) ON DELETE CASCADE,
  accent TEXT NOT NULL DEFAULT 'en-US' CHECK (accent IN ('en-US', 'en-GB')),
  voice TEXT NOT NULL DEFAULT 'nova',
  playback_rate REAL NOT NULL DEFAULT 1,
  sentence_gap_ms INTEGER NOT NULL DEFAULT 0,
  translation_visible INTEGER NOT NULL DEFAULT 1,
  monthly_budget_micro_usd INTEGER NOT NULL DEFAULT 5000000,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '未命名外刊',
  title_zh TEXT,
  source TEXT,
  published_at TEXT,
  original_filename TEXT,
  original_r2_key TEXT,
  status TEXT NOT NULL DEFAULT 'uploading' CHECK (
    status IN ('uploading','extracting','needs_review','queued','translating','voicing','ready','failed')
  ),
  page_count INTEGER NOT NULL DEFAULT 0,
  reserved_micro_usd INTEGER NOT NULL DEFAULT 0,
  reservation_released INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS articles_owner_created_idx
  ON articles(owner_email, created_at DESC);

CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  mime_type TEXT NOT NULL,
  extracted_text TEXT,
  r2_key TEXT,
  rotation INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(article_id, position)
);

CREATE TABLE IF NOT EXISTS paragraphs (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  source_text TEXT NOT NULL,
  translation_zh TEXT,
  source_hash TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(article_id, position)
);

CREATE TABLE IF NOT EXISTS sentences (
  id TEXT PRIMARY KEY,
  paragraph_id TEXT NOT NULL REFERENCES paragraphs(id) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  source_text TEXT NOT NULL,
  audio_r2_key TEXT,
  duration_ms INTEGER,
  audio_status TEXT NOT NULL DEFAULT 'pending' CHECK (audio_status IN ('pending','processing','ready','failed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(paragraph_id, position)
);

CREATE INDEX IF NOT EXISTS sentences_article_idx ON sentences(article_id, position);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  step TEXT NOT NULL CHECK (step IN ('extract','translate','voice')),
  item_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','completed','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(article_id, step, item_id)
);

CREATE TABLE IF NOT EXISTS lookup_cache (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
  cache_key TEXT NOT NULL,
  surface TEXT NOT NULL,
  lemma TEXT NOT NULL,
  ipa TEXT NOT NULL,
  meaning_zh TEXT NOT NULL,
  sentence TEXT NOT NULL,
  audio_r2_key TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(owner_email, cache_key)
);

CREATE TABLE IF NOT EXISTS vocabulary (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  sentence_id TEXT REFERENCES sentences(id) ON DELETE SET NULL,
  surface TEXT NOT NULL,
  lemma TEXT NOT NULL,
  ipa TEXT NOT NULL,
  meaning_zh TEXT NOT NULL,
  sentence_snapshot TEXT NOT NULL,
  mastered INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(owner_email, article_id, lemma, sentence_snapshot)
);

CREATE INDEX IF NOT EXISTS vocabulary_owner_idx ON vocabulary(owner_email, mastered, created_at DESC);

CREATE TABLE IF NOT EXISTS reading_progress (
  owner_email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  sentence_id TEXT REFERENCES sentences(id) ON DELETE SET NULL,
  progress REAL NOT NULL DEFAULT 0,
  seconds_spent INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(owner_email, article_id)
);

CREATE TABLE IF NOT EXISTS checkins (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  checkin_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(owner_email, article_id),
  UNIQUE(owner_email, checkin_date)
);

CREATE INDEX IF NOT EXISTS checkins_owner_date_idx ON checkins(owner_email, checkin_date DESC);

CREATE TABLE IF NOT EXISTS usage_ledger (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
  article_id TEXT REFERENCES articles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('reserve','release','text','speech','lookup')),
  amount_micro_usd INTEGER NOT NULL,
  input_units INTEGER NOT NULL DEFAULT 0,
  output_units INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS usage_owner_month_idx ON usage_ledger(owner_email, created_at);
