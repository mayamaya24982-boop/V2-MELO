import type { BookmarkRecord, HistoryRecord, SavedQueueRecord, StatsOverview, TrackNoteRecord } from '@melo/shared';
import type { SqlClient } from '../client.js';
import { NotFoundError, num, nullableString, toMs } from '../sql.js';

interface RawHistory {
  id: number | string;
  user_id: string;
  guild_id: string | null;
  track_key: string;
  title: string;
  author: string;
  identifier: string;
  uri: string | null;
  cover_url: string | null;
  duration_ms: number | string;
  source_name: string | null;
  played_ms: number | string;
  completed: boolean;
  played_at: Date | string;
}

export interface HistoryInsert {
  userId: string;
  guildId: string | null;
  trackKey: string;
  title: string;
  author: string;
  identifier: string;
  uri: string | null;
  coverUrl: string | null;
  durationMs: number;
  sourceName: string | null;
  playedMs: number;
  completed: boolean;
}

export type StatsRange = 'week' | 'month' | 'year' | 'all';

export function rangeToDate(range: StatsRange, now = new Date()): Date | null {
  if (range === 'all') return null;
  const start = new Date(now);
  if (range === 'week') start.setUTCDate(start.getUTCDate() - 7);
  if (range === 'month') start.setUTCMonth(start.getUTCMonth() - 1);
  if (range === 'year') start.setUTCFullYear(start.getUTCFullYear() - 1);
  return start;
}

function mapHistory(row: RawHistory): HistoryRecord {
  return {
    id: String(row.id),
    userId: row.user_id,
    guildId: row.guild_id ?? '',
    title: row.title,
    author: row.author,
    identifier: row.identifier,
    uri: row.uri,
    coverUrl: row.cover_url,
    durationMs: num(row.duration_ms),
    sourceName: row.source_name,
    playedAt: toMs(row.played_at),
    playedMs: num(row.played_ms),
    completed: row.completed === true
  };
}

export class MusicRepository {
  constructor(private readonly db: SqlClient) {}

  // ── Favourites ──────────────────────────────────────────────────────────
  async addFavourite(userId: string, input: Omit<HistoryInsert, 'userId' | 'guildId' | 'playedMs' | 'completed'>): Promise<void> {
    await this.db.query('INSERT INTO users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [userId]);
    await this.db.query(
      `INSERT INTO favourites (user_id, track_key, title, author, identifier, uri, cover_url, duration_ms, source_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (user_id, track_key) DO UPDATE SET title = EXCLUDED.title, cover_url = COALESCE(EXCLUDED.cover_url, favourites.cover_url)`,
      [userId, input.trackKey, input.title, input.author, input.identifier, input.uri, input.coverUrl, input.durationMs, input.sourceName]
    );
  }

  async removeFavourite(userId: string, trackKey: string): Promise<boolean> {
    const { rowCount } = await this.db.query('DELETE FROM favourites WHERE user_id = $1 AND track_key = $2', [userId, trackKey]);
    return (rowCount ?? 0) > 0;
  }

  async isFavourite(userId: string, trackKey: string): Promise<boolean> {
    const { rows } = await this.db.query('SELECT 1 FROM favourites WHERE user_id = $1 AND track_key = $2', [userId, trackKey]);
    return rows.length > 0;
  }

  async listFavourites(userId: string, limit = 50): Promise<HistoryRecord[]> {
    const { rows } = await this.db.query<RawHistory>(
      `SELECT 0 AS id, user_id, NULL AS guild_id, track_key, title, author, identifier, uri, cover_url, duration_ms, source_name,
              0 AS played_ms, FALSE AS completed, created_at AS played_at
       FROM favourites WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [userId, Math.min(200, limit)]
    );
    return rows.map(mapHistory);
  }

  async favouriteCount(userId: string): Promise<number> {
    const { rows } = await this.db.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM favourites WHERE user_id = $1', [userId]);
    return num(rows[0]?.count);
  }

  // ── Listening history ──────────────────────────────────────────────────
  async recordPlay(entry: HistoryInsert): Promise<void> {
    if (!entry.userId || !entry.trackKey) return;
    await this.db.query('INSERT INTO users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [entry.userId]);
    await this.db.query(
      `INSERT INTO listening_history
        (user_id, guild_id, track_key, title, author, identifier, uri, cover_url, duration_ms, source_name, played_ms, completed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        entry.userId,
        entry.guildId,
        entry.trackKey,
        entry.title,
        entry.author,
        entry.identifier,
        entry.uri,
        entry.coverUrl,
        entry.durationMs,
        entry.sourceName,
        entry.playedMs,
        entry.completed
      ]
    );
  }

  async history(userId: string, page = 0, pageSize = 10, query?: string): Promise<{ items: HistoryRecord[]; total: number }> {
    const offset = Math.max(0, page) * pageSize;
    const params: unknown[] = [userId];
    let filter = '';
    if (query) {
      params.push(`%${query.toLowerCase()}%`);
      filter = ` AND (LOWER(title) LIKE $${params.length} OR LOWER(author) LIKE $${params.length})`;
    }
    const count = await this.db.query<{ count: number }>(`SELECT COUNT(*)::int AS count FROM listening_history WHERE user_id = $1${filter}`, params);
    const listParams = [...params, pageSize, offset];
    const { rows } = await this.db.query<RawHistory>(
      `SELECT * FROM listening_history WHERE user_id = $1${filter}
       ORDER BY played_at DESC LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );
    return { items: rows.map(mapHistory), total: num(count.rows[0]?.count) };
  }

  async recentlyPlayed(userId: string, limit = 20): Promise<HistoryRecord[]> {
    const { rows } = await this.db.query<RawHistory>(
      'SELECT * FROM listening_history WHERE user_id = $1 ORDER BY played_at DESC LIMIT $2',
      [userId, Math.min(100, limit)]
    );
    return rows.map(mapHistory);
  }

  async clearHistory(userId: string): Promise<number> {
    const { rowCount } = await this.db.query('DELETE FROM listening_history WHERE user_id = $1', [userId]);
    return rowCount ?? 0;
  }

  /** Only rows for tracks the user actually played, used for recommendation input. */
  async recommendationInput(userId: string, limit = 60): Promise<Array<{ title: string; author: string }>> {
    const { rows } = await this.db.query<{ title: string; author: string }>(
      'SELECT title, author FROM listening_history WHERE user_id = $1 ORDER BY played_at DESC LIMIT $2',
      [userId, Math.min(500, limit)]
    );
    return rows;
  }

  // ── Statistics ──────────────────────────────────────────────────────────
  async stats(userId: string, range: StatsRange = 'month'): Promise<StatsOverview> {
    const from = rangeToDate(range);
    const params: unknown[] = [userId];
    let filter = '';
    if (from) {
      params.push(from.toISOString());
      filter = ` AND played_at >= $${params.length}`;
    }
    const totals = await this.db.query<{ listening: number; plays: number; tracks: number; artists: number }>(
      `SELECT COALESCE(SUM(played_ms), 0)::bigint AS listening,
              COUNT(*)::int AS plays,
              COUNT(DISTINCT track_key)::int AS tracks,
              COUNT(DISTINCT LOWER(author))::int AS artists
       FROM listening_history WHERE user_id = $1${filter}`,
      params
    );
    const topArtists = await this.db.query<{ author: string; plays: number; listening: number }>(
      `SELECT author, COUNT(*)::int AS plays, COALESCE(SUM(played_ms), 0)::bigint AS listening
       FROM listening_history WHERE user_id = $1${filter}
       GROUP BY author ORDER BY plays DESC LIMIT 5`,
      params
    );
    const topTracks = await this.db.query<{ title: string; author: string; plays: number; cover: string | null }>(
      `SELECT title, author, COUNT(*)::int AS plays, MAX(cover_url) AS cover
       FROM listening_history WHERE user_id = $1${filter}
       GROUP BY title, author ORDER BY plays DESC LIMIT 5`,
      params
    );
    const daily = await this.db.query<{ day: string; listening: number; plays: number }>(
      `SELECT TO_CHAR(date_trunc('day', played_at), 'YYYY-MM-DD') AS day,
              COALESCE(SUM(played_ms), 0)::bigint AS listening,
              COUNT(*)::int AS plays
       FROM listening_history WHERE user_id = $1 AND played_at >= now() - interval '28 days'
       GROUP BY 1 ORDER BY 1 ASC`,
      [userId]
    );
    const favCount = await this.favouriteCount(userId);
    const playlistCount = await this.db.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM playlists WHERE owner_id = $1', [userId]);
    const now = Date.now();
    return {
      totalListeningMs: num(totals.rows[0]?.listening),
      tracksPlayed: num(totals.rows[0]?.plays),
      uniqueTracks: num(totals.rows[0]?.tracks),
      uniqueArtists: num(totals.rows[0]?.artists),
      favouriteSongs: favCount,
      playlists: num(playlistCount.rows[0]?.count),
      topArtists: topArtists.rows.map((r) => ({ artist: r.author, plays: num(r.plays), listeningMs: num(r.listening) })),
      topTracks: topTracks.rows.map((r) => ({ title: r.title, author: r.author, plays: num(r.plays), coverUrl: r.cover })),
      daily: daily.rows.map((r) => ({ date: r.day, listeningMs: num(r.listening), plays: num(r.plays) })),
      range: { from: from ? from.getTime() : 0, to: now }
    };
  }

  // ── Bookmarks + notes ───────────────────────────────────────────────────
  async addBookmark(input: {
    userId: string;
    title: string;
    author: string;
    identifier: string;
    uri: string | null;
    positionMs: number;
    note?: string | null;
  }): Promise<BookmarkRecord> {
    await this.db.query('INSERT INTO users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [input.userId]);
    const { rows } = await this.db.query<{ id: string; created_at: Date | string }>(
      `INSERT INTO bookmarks (user_id, title, author, identifier, uri, position_ms, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, created_at`,
      [input.userId, input.title, input.author, input.identifier, input.uri, Math.max(0, input.positionMs), input.note ?? null]
    );
    return {
      id: rows[0]!.id,
      userId: input.userId,
      title: input.title,
      author: input.author,
      identifier: input.identifier,
      uri: input.uri,
      positionMs: Math.max(0, input.positionMs),
      note: input.note ?? null,
      createdAt: toMs(rows[0]!.created_at)
    };
  }

  async listBookmarks(userId: string): Promise<BookmarkRecord[]> {
    const { rows } = await this.db.query<{
      id: string;
      user_id: string;
      title: string;
      author: string;
      identifier: string;
      uri: string | null;
      position_ms: number | string;
      note: string | null;
      created_at: Date | string;
    }>('SELECT * FROM bookmarks WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100', [userId]);
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      title: r.title,
      author: r.author,
      identifier: r.identifier,
      uri: r.uri,
      positionMs: num(r.position_ms),
      note: r.note,
      createdAt: toMs(r.created_at)
    }));
  }

  async deleteBookmark(userId: string, id: string): Promise<boolean> {
    const { rowCount } = await this.db.query('DELETE FROM bookmarks WHERE user_id = $1 AND id = $2', [userId, id]);
    return (rowCount ?? 0) > 0;
  }

  async upsertNote(input: { userId: string; trackKey: string; title: string; author: string; note: string }): Promise<TrackNoteRecord> {
    await this.db.query('INSERT INTO users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [input.userId]);
    const { rows } = await this.db.query<{ id: string; created_at: Date | string; updated_at: Date | string }>(
      `INSERT INTO track_notes (user_id, track_key, title, author, note)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, track_key) DO UPDATE SET note = EXCLUDED.note, updated_at = now()
       RETURNING id, created_at, updated_at`,
      [input.userId, input.trackKey, input.title, input.author, input.note.slice(0, 2000)]
    );
    return {
      id: rows[0]!.id,
      userId: input.userId,
      trackKey: input.trackKey,
      title: input.title,
      author: input.author,
      note: input.note.slice(0, 2000),
      createdAt: toMs(rows[0]!.created_at),
      updatedAt: toMs(rows[0]!.updated_at)
    };
  }

  async notes(userId: string): Promise<TrackNoteRecord[]> {
    const { rows } = await this.db.query<{
      id: string;
      user_id: string;
      track_key: string;
      title: string;
      author: string;
      note: string;
      created_at: Date | string;
      updated_at: Date | string;
    }>('SELECT * FROM track_notes WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 100', [userId]);
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      trackKey: r.track_key,
      title: r.title,
      author: r.author,
      note: r.note,
      createdAt: toMs(r.created_at),
      updatedAt: toMs(r.updated_at)
    }));
  }

  async deleteNote(userId: string, trackKey: string): Promise<boolean> {
    const { rowCount } = await this.db.query('DELETE FROM track_notes WHERE user_id = $1 AND track_key = $2', [userId, trackKey]);
    return (rowCount ?? 0) > 0;
  }

  // ── Saved queues ───────────────────────────────────────────────────────
  async saveQueue(input: {
    userId: string;
    guildId: string;
    name: string;
    tracks: unknown;
    size: number;
    totalDurationMs: number;
  }): Promise<SavedQueueRecord> {
    await this.db.query('INSERT INTO users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [input.userId]);
    const { rows } = await this.db.query<{ id: string; created_at: Date | string }>(
      `INSERT INTO saved_queues (user_id, guild_id, name, tracks, size, total_duration_ms)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, created_at`,
      [input.userId, input.guildId, input.name.slice(0, 80), JSON.stringify(input.tracks), input.size, input.totalDurationMs]
    );
    return {
      id: rows[0]!.id,
      userId: input.userId,
      guildId: input.guildId,
      name: input.name.slice(0, 80),
      size: input.size,
      totalDurationMs: input.totalDurationMs,
      createdAt: toMs(rows[0]!.created_at)
    };
  }

  async listSavedQueues(userId: string): Promise<SavedQueueRecord[]> {
    const { rows } = await this.db.query<{
      id: string;
      user_id: string;
      guild_id: string;
      name: string;
      size: number | string;
      total_duration_ms: number | string;
      created_at: Date | string;
    }>('SELECT id, user_id, guild_id, name, size, total_duration_ms, created_at FROM saved_queues WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [userId]);
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      guildId: r.guild_id,
      name: r.name,
      size: num(r.size),
      totalDurationMs: num(r.total_duration_ms),
      createdAt: toMs(r.created_at)
    }));
  }

  async getSavedQueue(userId: string, id: string): Promise<{ record: SavedQueueRecord; tracks: unknown } | null> {
    const { rows } = await this.db.query<{
      id: string;
      user_id: string;
      guild_id: string;
      name: string;
      size: number | string;
      total_duration_ms: number | string;
      created_at: Date | string;
      tracks: unknown;
    }>('SELECT * FROM saved_queues WHERE user_id = $1 AND id = $2', [userId, id]);
    const row = rows[0];
    if (!row) return null;
    return {
      record: {
        id: row.id,
        userId: row.user_id,
        guildId: row.guild_id,
        name: row.name,
        size: num(row.size),
        totalDurationMs: num(row.total_duration_ms),
        createdAt: toMs(row.created_at)
      },
      tracks: typeof row.tracks === 'string' ? JSON.parse(row.tracks) : row.tracks
    };
  }

  async deleteSavedQueue(userId: string, id: string): Promise<boolean> {
    const { rowCount } = await this.db.query('DELETE FROM saved_queues WHERE user_id = $1 AND id = $2', [userId, id]);
    return (rowCount ?? 0) > 0;
  }

  /** Server-wide track leaderboard (aggregate only, no per-user exposure). */
  async guildTopTracks(guildId: string, limit = 5): Promise<Array<{ title: string; author: string; plays: number }>> {
    const { rows } = await this.db.query<{ title: string; author: string; plays: number }>(
      `SELECT title, author, COUNT(*)::int AS plays FROM listening_history
       WHERE guild_id = $1 GROUP BY title, author ORDER BY plays DESC LIMIT $2`,
      [guildId, Math.min(20, limit)]
    );
    return rows.map((r) => ({ title: r.title, author: r.author, plays: num(r.plays) }));
  }

  async deleteGuildHistory(guildId: string): Promise<number> {
    const { rowCount } = await this.db.query('DELETE FROM listening_history WHERE guild_id = $1', [guildId]);
    return rowCount ?? 0;
  }
}

// ── Presets, session restore, caches ──────────────────────────────────────

export interface PresetRow {
  id: string;
  ownerId: string | null;
  guildId: string | null;
  name: string;
  bands: number[];
  effects: Record<string, unknown>;
  preamp: number;
  isPublic: boolean;
  createdAt: number;
  updatedAt: number;
}

interface RawPreset {
  id: string;
  owner_id: string | null;
  guild_id: string | null;
  name: string;
  bands: unknown;
  effects: unknown;
  preamp: number;
  is_public: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

function mapPreset(row: RawPreset): PresetRow {
  return {
    id: row.id,
    ownerId: row.owner_id,
    guildId: row.guild_id,
    name: row.name,
    bands: parseJson<number[]>(row.bands, []),
    effects: parseJson<Record<string, unknown>>(row.effects, {}),
    preamp: num(row.preamp),
    isPublic: row.is_public === true,
    createdAt: toMs(row.created_at),
    updatedAt: toMs(row.updated_at)
  };
}

/**
 * Persistent controller panels.
 *
 * A guild has at most one panel per surface (e.g. `player`). Updating edits the
 * same message in place, so the player refreshes without flooding the channel —
 * and after a restart the bot can adopt the message it already owns.
 */
export class ControllerMessagesRepository {
  constructor(private readonly db: SqlClient) {}

  async get(guildId: string, surface: string): Promise<{ channelId: string; messageId: string } | null> {
    const { rows } = await this.db.query<{ channel_id: string; message_id: string }>(
      'SELECT channel_id, message_id FROM controller_messages WHERE guild_id = $1 AND surface = $2',
      [guildId, surface]
    );
    const row = rows[0];
    return row ? { channelId: row.channel_id, messageId: row.message_id } : null;
  }

  async save(guildId: string, surface: string, channelId: string, messageId: string): Promise<void> {
    await this.db.query(
      `INSERT INTO controller_messages (guild_id, surface, channel_id, message_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (guild_id, surface) DO UPDATE SET channel_id = EXCLUDED.channel_id, message_id = EXCLUDED.message_id, updated_at = now()`,
      [guildId, surface, channelId, messageId]
    );
  }

  async remove(guildId: string, surface: string): Promise<void> {
    await this.db.query('DELETE FROM controller_messages WHERE guild_id = $1 AND surface = $2', [guildId, surface]);
  }
}

export class PresetsRepository {
  constructor(private readonly db: SqlClient) {}

  async listForUser(userId: string): Promise<PresetRow[]> {
    const { rows } = await this.db.query<RawPreset>(
      'SELECT * FROM eq_presets WHERE owner_id = $1 OR is_public = TRUE ORDER BY (owner_id = $1) DESC, created_at DESC LIMIT 100',
      [userId]
    );
    return rows.map(mapPreset);
  }

  async listForGuild(guildId: string): Promise<PresetRow[]> {
    const { rows } = await this.db.query<RawPreset>('SELECT * FROM eq_presets WHERE guild_id = $1 ORDER BY created_at DESC LIMIT 50', [guildId]);
    return rows.map(mapPreset);
  }

  async create(input: {
    ownerId: string | null;
    guildId?: string | null;
    name: string;
    bands: number[];
    effects?: Record<string, unknown>;
    preamp?: number;
    isPublic?: boolean;
  }): Promise<PresetRow> {
    if (input.ownerId) await this.db.query('INSERT INTO users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [input.ownerId]);
    const { rows } = await this.db.query<RawPreset>(
      `INSERT INTO eq_presets (owner_id, guild_id, name, bands, effects, preamp, is_public)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [input.ownerId, input.guildId ?? null, input.name.slice(0, 50), JSON.stringify(input.bands), JSON.stringify(input.effects ?? {}), input.preamp ?? 1, input.isPublic ?? false]
    );
    return mapPreset(rows[0]!);
  }

  async update(id: string, ownerId: string, patch: Partial<{ name: string; bands: number[]; effects: Record<string, unknown>; preamp: number }>): Promise<PresetRow> {
    const { rows } = await this.db.query<RawPreset>('SELECT * FROM eq_presets WHERE id = $1', [id]);
    const existing = rows[0];
    if (!existing || existing.owner_id !== ownerId) throw new NotFoundError('Preset', id);
    const { rows: updated } = await this.db.query<RawPreset>(
      `UPDATE eq_presets SET
        name = COALESCE($3, name),
        bands = COALESCE($4, bands),
        effects = COALESCE($5, effects),
        preamp = COALESCE($6, preamp)
       WHERE id = $1 AND owner_id = $2 RETURNING *`,
      [
        id,
        ownerId,
        patch.name ? patch.name.slice(0, 50) : null,
        patch.bands ? JSON.stringify(patch.bands) : null,
        patch.effects ? JSON.stringify(patch.effects) : null,
        patch.preamp ?? null
      ]
    );
    return mapPreset(updated[0]!);
  }

  async delete(id: string, ownerId: string): Promise<boolean> {
    const { rowCount } = await this.db.query('DELETE FROM eq_presets WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    return (rowCount ?? 0) > 0;
  }
}

export class SessionStoreRepository {
  constructor(private readonly db: SqlClient) {}

  async save(guildId: string, state: unknown): Promise<void> {
    await this.db.query(
      `INSERT INTO session_restore (guild_id, state) VALUES ($1, $2)
       ON CONFLICT (guild_id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`,
      [guildId, JSON.stringify(state)]
    );
  }

  async load(guildId: string): Promise<unknown | null> {
    const { rows } = await this.db.query<{ state: unknown; updated_at: Date | string }>('SELECT state, updated_at FROM session_restore WHERE guild_id = $1', [
      guildId
    ]);
    const row = rows[0];
    if (!row) return null;
    // sessions older than 6 hours are stale
    if (Date.now() - toMs(row.updated_at) > 6 * 3600_000) return null;
    return parseJson<unknown>(row.state, null);
  }

  async clear(guildId: string): Promise<void> {
    await this.db.query('DELETE FROM session_restore WHERE guild_id = $1', [guildId]);
  }
}

export class CacheRepository {
  constructor(private readonly db: SqlClient) {}

  async get<T>(key: string): Promise<T | null> {
    const { rows } = await this.db.query<{ payload: unknown; expires_at: Date | string }>(
      'SELECT payload, expires_at FROM discovery_cache WHERE cache_key = $1',
      [key]
    );
    const row = rows[0];
    if (!row || toMs(row.expires_at) < Date.now()) return null;
    return parseJson<T>(row.payload, null as T);
  }

  async set(key: string, payload: unknown, ttlMs: number): Promise<void> {
    await this.db.query(
      `INSERT INTO discovery_cache (cache_key, payload, expires_at) VALUES ($1, $2, $3)
       ON CONFLICT (cache_key) DO UPDATE SET payload = EXCLUDED.payload, expires_at = EXCLUDED.expires_at`,
      [key, JSON.stringify(payload), new Date(Date.now() + ttlMs).toISOString()]
    );
  }

  async getLyrics(trackKey: string): Promise<unknown | null> {
    const { rows } = await this.db.query<{ payload: unknown }>('SELECT payload FROM lyrics_cache WHERE track_key = $1', [trackKey]);
    return rows[0] ? parseJson<unknown>(rows[0].payload, null) : null;
  }

  async setLyrics(trackKey: string, payload: unknown, provider: string): Promise<void> {
    await this.db.query(
      `INSERT INTO lyrics_cache (track_key, payload, provider) VALUES ($1, $2, $3)
       ON CONFLICT (track_key) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = now()`,
      [trackKey, JSON.stringify(payload), provider]
    );
  }

  /** Housekeeping: drop expired discovery entries and old lyrics. */
  async prune(): Promise<void> {
    await this.db.query('DELETE FROM discovery_cache WHERE expires_at < now()');
    await this.db.query("DELETE FROM lyrics_cache WHERE fetched_at < now() - interval '90 days'");
    await this.db.query("DELETE FROM dashboard_sessions WHERE expires_at < now()");
  }
}

export class DashboardSessionsRepository {
  constructor(private readonly db: SqlClient) {}

  async create(input: { id: string; userId: string; userAgent?: string | null; expiresAt: Date }): Promise<void> {
    await this.db.query('INSERT INTO users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [input.userId]);
    await this.db.query('INSERT INTO dashboard_sessions (id, user_id, user_agent, expires_at) VALUES ($1, $2, $3, $4)', [
      input.id,
      input.userId,
      input.userAgent ?? null,
      input.expiresAt.toISOString()
    ]);
  }

  async touch(id: string, newExpiry: Date): Promise<string | null> {
    const { rows } = await this.db.query<{ user_id: string; expires_at: Date | string }>(
      'UPDATE dashboard_sessions SET expires_at = $2 WHERE id = $1 RETURNING user_id, expires_at',
      [id, newExpiry.toISOString()]
    );
    return rows[0] ? rows[0].user_id : null;
  }

  async delete(id: string): Promise<void> {
    await this.db.query('DELETE FROM dashboard_sessions WHERE id = $1', [id]);
  }

  async deleteAllForUser(userId: string): Promise<void> {
    await this.db.query('DELETE FROM dashboard_sessions WHERE user_id = $1', [userId]);
  }
}
