-- MELO initial schema
-- PostgreSQL 15+ (Render PostgreSQL 16, PGlite for tests)
-- All timestamps are stored as timestamptz; generated IDs are UUID v4.

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Identity ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,                    -- Discord snowflake
  username TEXT,
  global_name TEXT,
  avatar_hash TEXT,
  is_premium BOOLEAN NOT NULL DEFAULT FALSE,
  premium_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS guilds (
  id TEXT PRIMARY KEY,
  name TEXT,
  icon_hash TEXT,
  owner_id TEXT,
  member_count INTEGER,
  bot_joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS guild_configs (
  guild_id TEXT PRIMARY KEY REFERENCES guilds(id) ON DELETE CASCADE,
  dj_role_ids TEXT[] NOT NULL DEFAULT '{}',
  default_volume INTEGER NOT NULL DEFAULT 80 CHECK (default_volume BETWEEN 0 AND 200),
  max_queue_size INTEGER NOT NULL DEFAULT 500 CHECK (max_queue_size BETWEEN 1 AND 5000),
  request_channel_id TEXT,
  music_channel_ids TEXT[] NOT NULL DEFAULT '{}',
  vote_skip_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  vote_skip_ratio REAL NOT NULL DEFAULT 0.5,
  autoplay_default BOOLEAN NOT NULL DEFAULT FALSE,
  fair_queue_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  fair_queue_max_ahead INTEGER NOT NULL DEFAULT 3,
  announce_now_playing BOOLEAN NOT NULL DEFAULT TRUE,
  twenty_four_seven BOOLEAN NOT NULL DEFAULT FALSE,
  restrict_to_dj BOOLEAN NOT NULL DEFAULT FALSE,
  custom_emojis JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_prefs (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  default_volume INTEGER NOT NULL DEFAULT 80 CHECK (default_volume BETWEEN 0 AND 200),
  filter_preset_id TEXT,
  autoplay BOOLEAN NOT NULL DEFAULT FALSE,
  theme TEXT NOT NULL DEFAULT 'dark',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Playlists ───────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  guild_id TEXT REFERENCES guilds(id) ON DELETE SET NULL,
  name VARCHAR(100) NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  description VARCHAR(500),
  artwork_url TEXT,
  color VARCHAR(7),
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  is_collaborative BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_playlists_owner ON playlists(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_playlists_guild ON playlists(guild_id) WHERE guild_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS playlist_tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  playlist_id UUID NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT 'Unknown artist',
  identifier TEXT NOT NULL,
  uri TEXT,
  cover_url TEXT,
  duration_ms BIGINT NOT NULL DEFAULT 0,
  source_name TEXT,
  added_by TEXT NOT NULL,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (playlist_id, position)
);

CREATE INDEX IF NOT EXISTS idx_playlist_tracks_playlist ON playlist_tracks(playlist_id, position);

CREATE TABLE IF NOT EXISTS playlist_collaborators (
  playlist_id UUID NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  can_edit BOOLEAN NOT NULL DEFAULT TRUE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (playlist_id, user_id)
);

-- ── Personal music ──────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS favourites (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  track_key TEXT NOT NULL,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT 'Unknown artist',
  identifier TEXT NOT NULL,
  uri TEXT,
  cover_url TEXT,
  duration_ms BIGINT NOT NULL DEFAULT 0,
  source_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, track_key)
);

CREATE INDEX IF NOT EXISTS idx_favourites_user ON favourites(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS listening_history (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  guild_id TEXT,
  track_key TEXT NOT NULL,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT 'Unknown artist',
  identifier TEXT NOT NULL,
  uri TEXT,
  cover_url TEXT,
  duration_ms BIGINT NOT NULL DEFAULT 0,
  source_name TEXT,
  played_ms BIGINT NOT NULL DEFAULT 0,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  played_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_history_user_time ON listening_history(user_id, played_at DESC);
CREATE INDEX IF NOT EXISTS idx_history_guild_time ON listening_history(guild_id, played_at DESC);
CREATE INDEX IF NOT EXISTS idx_history_track ON listening_history(user_id, track_key);

CREATE TABLE IF NOT EXISTS eq_presets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  guild_id TEXT REFERENCES guilds(id) ON DELETE CASCADE,
  name VARCHAR(50) NOT NULL,
  bands JSONB NOT NULL,
  effects JSONB NOT NULL DEFAULT '{}'::jsonb,
  preamp REAL NOT NULL DEFAULT 1,
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_id, name)
);

CREATE INDEX IF NOT EXISTS idx_presets_owner ON eq_presets(owner_id);
CREATE INDEX IF NOT EXISTS idx_presets_guild ON eq_presets(guild_id);

CREATE TABLE IF NOT EXISTS saved_queues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  guild_id TEXT NOT NULL,
  name VARCHAR(80) NOT NULL,
  tracks JSONB NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  total_duration_ms BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saved_queues_user ON saved_queues(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS session_restore (
  guild_id TEXT PRIMARY KEY,
  state JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bookmarks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT 'Unknown artist',
  identifier TEXT NOT NULL,
  uri TEXT,
  position_ms BIGINT NOT NULL DEFAULT 0,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON bookmarks(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS track_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  track_key TEXT NOT NULL,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT 'Unknown artist',
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, track_key)
);

CREATE TABLE IF NOT EXISTS shortcuts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(40) NOT NULL,
  action TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  guild_id TEXT,
  actor_id TEXT,
  action TEXT NOT NULL,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_guild ON audit_logs(guild_id, created_at DESC);

-- ── Caches ──────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS lyrics_cache (
  track_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  provider TEXT NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS discovery_cache (
  cache_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

-- ── Dashboard auth sessions (revocable) ─────────────────────────────────────

CREATE TABLE IF NOT EXISTS dashboard_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dashboard_sessions_user ON dashboard_sessions(user_id);

-- ── updated_at maintenance ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION melo_touch_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['users', 'guilds', 'guild_configs', 'user_prefs', 'playlists', 'eq_presets', 'track_notes']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_touch_updated_at ON %I', table_name);
    EXECUTE format('CREATE TRIGGER trg_touch_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION melo_touch_updated_at()', table_name);
  END LOOP;
END;
$$;

-- Persistent control panels (now-playing / studio) so a redesign update edits the
-- original message instead of spamming new ones. One panel per guild + surface.
CREATE TABLE IF NOT EXISTS controller_messages (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  surface TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, surface)
);
