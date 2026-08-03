ALTER TABLE articles ADD COLUMN audio_track_key TEXT;
ALTER TABLE sentences ADD COLUMN audio_start_ms INTEGER;
ALTER TABLE sentences ADD COLUMN audio_end_ms INTEGER;
