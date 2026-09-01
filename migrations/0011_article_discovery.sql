PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS discovery_sources (
  source_key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  feed_url TEXT NOT NULL,
  site_url TEXT NOT NULL,
  license_label TEXT NOT NULL,
  license_url TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_synced_at TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS discovery_items (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL REFERENCES discovery_sources(source_key) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  canonical_url TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  author TEXT,
  published_at TEXT NOT NULL,
  topics TEXT NOT NULL DEFAULT 'world',
  source_name TEXT NOT NULL,
  license_label TEXT NOT NULL,
  license_url TEXT,
  discovered_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(source_key, external_id),
  UNIQUE(canonical_url)
);

CREATE INDEX IF NOT EXISTS idx_discovery_items_published
  ON discovery_items(published_at DESC, id);
CREATE INDEX IF NOT EXISTS idx_discovery_items_source_published
  ON discovery_items(source_key, published_at DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS discovery_items_fts USING fts5(
  title,
  summary,
  topics,
  source_name,
  content='discovery_items',
  content_rowid='rowid',
  tokenize='porter unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS discovery_items_fts_insert AFTER INSERT ON discovery_items BEGIN
  INSERT INTO discovery_items_fts(rowid,title,summary,topics,source_name)
  VALUES (new.rowid,new.title,new.summary,new.topics,new.source_name);
END;

CREATE TRIGGER IF NOT EXISTS discovery_items_fts_delete AFTER DELETE ON discovery_items BEGIN
  INSERT INTO discovery_items_fts(discovery_items_fts,rowid,title,summary,topics,source_name)
  VALUES ('delete',old.rowid,old.title,old.summary,old.topics,old.source_name);
END;

CREATE TRIGGER IF NOT EXISTS discovery_items_fts_update AFTER UPDATE ON discovery_items BEGIN
  INSERT INTO discovery_items_fts(discovery_items_fts,rowid,title,summary,topics,source_name)
  VALUES ('delete',old.rowid,old.title,old.summary,old.topics,old.source_name);
  INSERT INTO discovery_items_fts(rowid,title,summary,topics,source_name)
  VALUES (new.rowid,new.title,new.summary,new.topics,new.source_name);
END;

CREATE TABLE IF NOT EXISTS discovery_query_cache (
  query_key TEXT PRIMARY KEY,
  original_query TEXT NOT NULL,
  english_query TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE articles ADD COLUMN origin_type TEXT NOT NULL DEFAULT 'upload'
  CHECK (origin_type IN ('upload','web'));
ALTER TABLE articles ADD COLUMN source_url TEXT;
ALTER TABLE articles ADD COLUMN source_author TEXT;
ALTER TABLE articles ADD COLUMN source_license TEXT;
ALTER TABLE articles ADD COLUMN discovery_item_id TEXT REFERENCES discovery_items(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_articles_owner_discovery
  ON articles(owner_email, discovery_item_id)
  WHERE discovery_item_id IS NOT NULL;

PRAGMA optimize;
