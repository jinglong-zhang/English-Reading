CREATE TABLE jobs_with_glossary (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  step TEXT NOT NULL CHECK (step IN ('extract','translate','voice','glossary')),
  item_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','completed','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(article_id, step, item_id)
);

INSERT INTO jobs_with_glossary
  (id,article_id,step,item_id,status,attempts,error_message,created_at,updated_at)
SELECT id,article_id,step,item_id,status,attempts,error_message,created_at,updated_at
FROM jobs;

DROP TABLE jobs;
ALTER TABLE jobs_with_glossary RENAME TO jobs;
