BEGIN;
SET LOCAL lock_timeout = '5s';
DROP VIEW IF EXISTS music_quiz_candidates;
DROP VIEW IF EXISTS music_catalog;
DROP VIEW IF EXISTS music_listener_song_stats;
DROP VIEW IF EXISTS music_song_stats;
CREATE TABLE IF NOT EXISTS music_songs (
  video_id VARCHAR(11) PRIMARY KEY CHECK (video_id ~ '^[a-zA-Z0-9_-]{11}$'),
  raw_title TEXT NOT NULL,
  artist TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS music_playbacks (
  playback_id UUID PRIMARY KEY,
  video_id VARCHAR(11) NOT NULL REFERENCES music_songs(video_id),
  room_session_id UUID NOT NULL,
  listened_ms BIGINT NOT NULL DEFAULT 0 CHECK (listened_ms BETWEEN 0 AND 86400000),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_heard_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Retire the quiz catalog without changing playback rows or qualified counts.
ALTER TABLE music_songs
  DROP COLUMN IF EXISTS song_title,
  DROP COLUMN IF EXISTS title_source,
  DROP COLUMN IF EXISTS album_tracks,
  DROP COLUMN IF EXISTS duration_seconds,
  DROP COLUMN IF EXISTS thumbnail_url;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema()
      AND table_name='music_playbacks' AND column_name='listener_id') THEN
    ALTER TABLE music_playbacks DROP CONSTRAINT music_playbacks_pkey;
    ALTER TABLE music_playbacks DROP COLUMN listener_id;
    ALTER TABLE music_playbacks ADD PRIMARY KEY(playback_id);
  END IF;
END $$;
DROP TABLE IF EXISTS music_listeners;
CREATE INDEX IF NOT EXISTS music_playbacks_song_idx ON music_playbacks(video_id);
CREATE OR REPLACE VIEW music_song_stats AS
  SELECT video_id, COUNT(*) FILTER (WHERE listened_ms >= 30000) AS play_count,
    SUM(listened_ms) AS listened_ms, MAX(last_heard_at) AS last_heard_at
  FROM music_playbacks GROUP BY video_id;
COMMIT;
