ALTER TABLE pronunciation_cache ADD COLUMN pronunciations_json TEXT;
ALTER TABLE pronunciation_cache ADD COLUMN dictionary_ipa TEXT;
ALTER TABLE pronunciation_cache ADD COLUMN parser_version INTEGER NOT NULL DEFAULT 0;
