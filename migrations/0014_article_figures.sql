PRAGMA foreign_keys = OFF;

ALTER TABLE articles ADD COLUMN figures_synced_at TEXT;
ALTER TABLE articles ADD COLUMN figures_error TEXT;

CREATE TABLE IF NOT EXISTS article_figures (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  after_paragraph_position INTEGER NOT NULL DEFAULT -1,
  source_url TEXT NOT NULL,
  object_key TEXT,
  alt_text TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  width INTEGER,
  height INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready','failed')),
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(article_id, position)
);

CREATE INDEX IF NOT EXISTS article_figures_article_position_idx
  ON article_figures(article_id, position);

CREATE TABLE jobs_with_figures (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  step TEXT NOT NULL CHECK (step IN ('extract','translate','voice','glossary','figures')),
  item_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','completed','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(article_id, step, item_id)
);

INSERT INTO jobs_with_figures
  (id,article_id,step,item_id,status,attempts,error_message,created_at,updated_at)
SELECT id,article_id,step,item_id,status,attempts,error_message,created_at,updated_at
FROM jobs;

DROP TABLE jobs;
ALTER TABLE jobs_with_figures RENAME TO jobs;

PRAGMA foreign_keys = ON;
PRAGMA optimize;
