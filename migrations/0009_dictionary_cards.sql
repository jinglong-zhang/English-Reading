ALTER TABLE lookup_cache ADD COLUMN part_of_speech TEXT;
ALTER TABLE lookup_cache ADD COLUMN form_label TEXT;
ALTER TABLE lookup_cache ADD COLUMN definitions_zh_json TEXT;

ALTER TABLE pronunciation_cache ADD COLUMN dictionary_headword TEXT;
ALTER TABLE pronunciation_cache ADD COLUMN entries_json TEXT;
UPDATE pronunciation_cache SET checked_at=datetime('now','-31 days') WHERE entries_json IS NULL;

ALTER TABLE vocabulary ADD COLUMN part_of_speech TEXT;
ALTER TABLE vocabulary ADD COLUMN form_label TEXT;
ALTER TABLE vocabulary ADD COLUMN definitions_zh_json TEXT;
ALTER TABLE vocabulary ADD COLUMN definitions_en_json TEXT;
