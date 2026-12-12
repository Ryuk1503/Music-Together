async function initAccounts(db) {
  await db.query(`
    CREATE SEQUENCE IF NOT EXISTS account_public_id_seq;
    CREATE TABLE IF NOT EXISTS accounts (
      id UUID PRIMARY KEY, username TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
      public_id TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
      is_admin BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS account_profiles (
      id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '', avatar_url TEXT NOT NULL DEFAULT '',
      cover_url TEXT NOT NULL DEFAULT '', notes BIGINT NOT NULL DEFAULT 0 CHECK(notes>=0),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS account_music_playbacks (
      account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      playback_id UUID NOT NULL,
      video_id VARCHAR(11) NOT NULL,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      search_title TEXT NOT NULL,
      artist_key TEXT NOT NULL,
      duration_seconds INTEGER NOT NULL,
      listened_ms BIGINT NOT NULL CHECK (listened_ms BETWEEN 1 AND 86400000),
      last_heard_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (account_id, playback_id)
    );
    ALTER TABLE account_music_playbacks
      ADD COLUMN IF NOT EXISTS personalization_eligible BOOLEAN NOT NULL DEFAULT TRUE;
    CREATE INDEX IF NOT EXISTS account_music_playbacks_video_idx
      ON account_music_playbacks (account_id, video_id);
    CREATE TABLE IF NOT EXISTS account_listening_intervals (
      account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      bucket_start_ms BIGINT NOT NULL,
      room_playback_id UUID NOT NULL,
      room_session_id UUID NOT NULL,
      video_id VARCHAR(11) NOT NULL,
      listened_ranges INT8MULTIRANGE NOT NULL,
      PRIMARY KEY (account_id, bucket_start_ms, room_playback_id)
    );
    CREATE INDEX IF NOT EXISTS account_listening_intervals_room_idx
      ON account_listening_intervals (room_session_id, bucket_start_ms, room_playback_id);
    ALTER TABLE accounts ADD COLUMN IF NOT EXISTS equipped_badge TEXT;
    ALTER TABLE account_profiles ADD COLUMN IF NOT EXISTS name_color TEXT NOT NULL DEFAULT ''
      CHECK (name_color = '' OR name_color ~ '^#[0-9A-Fa-f]{6}$');
    ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_equipped_badge_check;
    UPDATE accounts SET equipped_badge=NULL WHERE equipped_badge IN ('badge-fox', 'badge-shooting-star');
    ALTER TABLE accounts ADD CONSTRAINT accounts_equipped_badge_check
      CHECK (equipped_badge IN ('badge-cat', 'badge-vinyl', 'badge-whale', 'badge-moon', 'badge-jellyfish', 'badge-lily', 'badge-snowman'));
    ALTER TABLE accounts DROP COLUMN IF EXISTS private_room_background, DROP COLUMN IF EXISTS private_room_centerpiece;
    CREATE TABLE IF NOT EXISTS account_sessions (
      token_hash TEXT PRIMARY KEY, account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL
    );
    ALTER TABLE account_profiles ADD COLUMN IF NOT EXISTS fixed_notes BIGINT
      CHECK (fixed_notes >= 0);
    CREATE OR REPLACE FUNCTION preserve_fixed_notes() RETURNS trigger AS $$
    BEGIN
      IF NEW.fixed_notes IS NOT NULL THEN
        NEW.notes := NEW.fixed_notes;
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
    CREATE OR REPLACE TRIGGER account_profiles_fixed_notes
      BEFORE INSERT OR UPDATE ON account_profiles
      FOR EACH ROW EXECUTE FUNCTION preserve_fixed_notes();
    CREATE INDEX IF NOT EXISTS account_sessions_account_idx ON account_sessions(account_id);
    CREATE TABLE IF NOT EXISTS account_auth_limits (
      key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE TABLE IF NOT EXISTS account_events (
      id BIGSERIAL PRIMARY KEY, account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
      event TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS account_note_progress (
      account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      remainder_ms BIGINT NOT NULL DEFAULT 0 CHECK (remainder_ms >= 0 AND remainder_ms < 600000)
    );
    CREATE TABLE IF NOT EXISTS account_note_rewards (
      batch_id UUID NOT NULL,
      account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      elapsed_ms BIGINT NOT NULL CHECK (elapsed_ms > 0),
      awarded_notes BIGINT NOT NULL CHECK (awarded_notes >= 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY(batch_id, account_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS accounts_public_id_lower_idx ON accounts(lower(public_id));
    CREATE TABLE IF NOT EXISTS account_inventory (
      account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      item_id TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0),
      PRIMARY KEY(account_id, item_id)
    );
    CREATE TABLE IF NOT EXISTS account_shop_actions (
      account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      request_id UUID NOT NULL,
      action TEXT NOT NULL,
      payload TEXT NOT NULL,
      result JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY(account_id, request_id)
    );
    DELETE FROM account_inventory WHERE item_id IN ('badge-fox', 'badge-shooting-star');
    DELETE FROM account_inventory WHERE item_id='low-tea-table';
    DELETE FROM account_shop_actions WHERE result->>'itemId'='low-tea-table';
    CREATE TABLE IF NOT EXISTS system_announcements (
      id BIGSERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      sender TEXT NOT NULL DEFAULT 'Ban Quản Trị',
      category VARCHAR(20) NOT NULL DEFAULT 'general',
      include_future_users BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE system_announcements ADD COLUMN IF NOT EXISTS include_future_users BOOLEAN NOT NULL DEFAULT true;
    ALTER TABLE system_announcements ADD COLUMN IF NOT EXISTS category VARCHAR(20) NOT NULL DEFAULT 'general';
    CREATE TABLE IF NOT EXISTS timebox_letters (
      id UUID PRIMARY KEY,
      sender_id UUID NOT NULL REFERENCES accounts(id),
      recipient_id UUID NOT NULL REFERENCES accounts(id),
      author TEXT NOT NULL,
      sender TEXT NOT NULL,
      title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
      content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 5000),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      deliver_at TIMESTAMPTZ NOT NULL,
      CHECK (sender_id <> recipient_id),
      CHECK (deliver_at >= created_at + interval '336 hours')
    );
    CREATE INDEX IF NOT EXISTS timebox_letters_recipient_due_idx ON timebox_letters(recipient_id, deliver_at DESC);
    CREATE TABLE IF NOT EXISTS account_playlists (
      account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'Favourite Song' CHECK (length(title) BETWEEN 1 AND 100),
      cover_url TEXT NOT NULL DEFAULT '', background_url TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS account_favourite_songs (
      account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      video_id TEXT NOT NULL CHECK (video_id ~ '^[A-Za-z0-9_-]{11}$'),
      title TEXT NOT NULL, author TEXT NOT NULL DEFAULT '', thumbnail_url TEXT NOT NULL DEFAULT '',
      duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds BETWEEN 0 AND 86400),
      added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (account_id, video_id)
    );
  `);
}
module.exports = { initAccounts };
