import type { ServerConfigRecord } from '@melo/shared';
import type { SqlClient } from '../client.js';
import { bool, jsonObject, num, nullableString, stringArray, toMs } from '../sql.js';

export interface GuildRow {
  id: string;
  name: string | null;
  iconHash: string | null;
  ownerId: string | null;
  memberCount: number | null;
  botJoinedAt: number;
}

interface RawGuild {
  id: string;
  name: string | null;
  icon_hash: string | null;
  owner_id: string | null;
  member_count: number | null;
  bot_joined_at: Date | string;
}

export const DEFAULT_SERVER_CONFIG: ServerConfigRecord = {
  guildId: '',
  djRoleIds: [],
  defaultVolume: 80,
  maxQueueSize: 500,
  requestChannelId: null,
  musicChannelIds: [],
  voteSkipEnabled: true,
  voteSkipRatio: 0.5,
  autoplayDefault: false,
  fairQueueEnabled: true,
  fairQueueMaxAhead: 3,
  announceNowPlaying: true,
  twentyFourSeven: false,
  restrictToDj: false,
  customEmojis: {},
  updatedAt: 0
};

interface RawConfig {
  guild_id: string;
  dj_role_ids: unknown;
  default_volume: number;
  max_queue_size: number;
  request_channel_id: string | null;
  music_channel_ids: unknown;
  vote_skip_enabled: boolean;
  vote_skip_ratio: number;
  autoplay_default: boolean;
  fair_queue_enabled: boolean;
  fair_queue_max_ahead: number;
  announce_now_playing: boolean;
  twenty_four_seven: boolean;
  restrict_to_dj: boolean;
  custom_emojis: unknown;
  updated_at: Date | string;
}

function mapConfig(row: RawConfig): ServerConfigRecord {
  return {
    guildId: row.guild_id,
    djRoleIds: stringArray(row.dj_role_ids),
    defaultVolume: num(row.default_volume),
    maxQueueSize: num(row.max_queue_size),
    requestChannelId: nullableString(row.request_channel_id),
    musicChannelIds: stringArray(row.music_channel_ids),
    voteSkipEnabled: bool(row.vote_skip_enabled),
    voteSkipRatio: num(row.vote_skip_ratio),
    autoplayDefault: bool(row.autoplay_default),
    fairQueueEnabled: bool(row.fair_queue_enabled),
    fairQueueMaxAhead: num(row.fair_queue_max_ahead),
    announceNowPlaying: bool(row.announce_now_playing),
    twentyFourSeven: bool(row.twenty_four_seven),
    restrictToDj: bool(row.restrict_to_dj),
    customEmojis: jsonObject<Record<string, string>>(row.custom_emojis, {}),
    updatedAt: toMs(row.updated_at)
  };
}

function guildIconUrl(id: string, hash: string | null, size = 128): string | null {
  if (!hash) return null;
  const ext = hash.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/icons/${id}/${hash}.${ext}?size=${size}`;
}

export interface GuildUsageRow {
  guildId: string;
  name: string | null;
  iconUrl: string | null;
  memberCount: number | null;
  tracksPlayed: number;
  topTrack: { title: string; plays: number } | null;
  uniqueTracks: number;
}

export class GuildsRepository {
  constructor(private readonly db: SqlClient) {}

  async upsert(input: { id: string; name?: string | null; iconHash?: string | null; ownerId?: string | null; memberCount?: number | null }): Promise<GuildRow> {
    const { rows } = await this.db.query<RawGuild>(
      `INSERT INTO guilds (id, name, icon_hash, owner_id, member_count)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET
         name = COALESCE(EXCLUDED.name, guilds.name),
         icon_hash = COALESCE(EXCLUDED.icon_hash, guilds.icon_hash),
         owner_id = COALESCE(EXCLUDED.owner_id, guilds.owner_id),
         member_count = COALESCE(EXCLUDED.member_count, guilds.member_count),
         updated_at = now()
       RETURNING *`,
      [input.id, input.name ?? null, input.iconHash ?? null, input.ownerId ?? null, input.memberCount ?? null]
    );
    const row = rows[0]!;
    return {
      id: row.id,
      name: row.name,
      iconHash: row.icon_hash,
      ownerId: row.owner_id,
      memberCount: row.member_count,
      botJoinedAt: toMs(row.bot_joined_at)
    };
  }

  async remove(id: string): Promise<void> {
    await this.db.query('DELETE FROM guilds WHERE id = $1', [id]);
  }

  async get(id: string): Promise<GuildRow | null> {
    const { rows } = await this.db.query<RawGuild>('SELECT * FROM guilds WHERE id = $1', [id]);
    const row = rows[0];
    return row
      ? { id: row.id, name: row.name, iconHash: row.icon_hash, ownerId: row.owner_id, memberCount: row.member_count, botJoinedAt: toMs(row.bot_joined_at) }
      : null;
  }

  iconUrl(id: string, hash: string | null): string | null {
    return guildIconUrl(id, hash);
  }

  async getConfig(guildId: string): Promise<ServerConfigRecord> {
    await this.ensureConfig(guildId);
    const { rows } = await this.db.query<RawConfig>('SELECT * FROM guild_configs WHERE guild_id = $1', [guildId]);
    return rows[0] ? mapConfig(rows[0]) : { ...DEFAULT_SERVER_CONFIG, guildId };
  }

  private async ensureConfig(guildId: string): Promise<void> {
    await this.db.query('INSERT INTO guilds (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [guildId]);
    await this.db.query('INSERT INTO guild_configs (guild_id) VALUES ($1) ON CONFLICT (guild_id) DO NOTHING', [guildId]);
  }

  async updateConfig(guildId: string, patch: Partial<ServerConfigRecord>): Promise<ServerConfigRecord> {
    await this.ensureConfig(guildId);
    const current = await this.getConfig(guildId);
    const next: ServerConfigRecord = { ...current, ...patch, guildId };
    await this.db.query(
      `UPDATE guild_configs SET
        dj_role_ids = $2, default_volume = $3, max_queue_size = $4, request_channel_id = $5,
        music_channel_ids = $6, vote_skip_enabled = $7, vote_skip_ratio = $8, autoplay_default = $9,
        fair_queue_enabled = $10, fair_queue_max_ahead = $11, announce_now_playing = $12,
        twenty_four_seven = $13, restrict_to_dj = $14, custom_emojis = $15
      WHERE guild_id = $1`,
      [
        guildId,
        next.djRoleIds,
        Math.max(0, Math.min(200, next.defaultVolume)),
        Math.max(1, Math.min(5000, next.maxQueueSize)),
        next.requestChannelId,
        next.musicChannelIds,
        next.voteSkipEnabled,
        Math.max(0.1, Math.min(1, next.voteSkipRatio)),
        next.autoplayDefault,
        next.fairQueueEnabled,
        Math.max(1, Math.min(20, next.fairQueueMaxAhead)),
        next.announceNowPlaying,
        next.twentyFourSeven,
        next.restrictToDj,
        JSON.stringify(next.customEmojis ?? {})
      ]
    );
    return this.getConfig(guildId);
  }

  /** Aggregate listening usage for a server. Only real rows are counted. */
  async usage(guildId: string): Promise<GuildUsageRow | null> {
    const guild = await this.get(guildId);
    if (!guild) return null;
    const totals = await this.db.query<{ plays: number; unique_tracks: number }>(
      `SELECT COUNT(*)::int AS plays, COUNT(DISTINCT history.track_key)::int AS unique_tracks
       FROM listening_history history WHERE history.guild_id = $1`,
      [guildId]
    );
    const top = await this.db.query<{ title: string; plays: number }>(
      `SELECT title, COUNT(*)::int AS plays FROM listening_history WHERE guild_id = $1 GROUP BY title ORDER BY plays DESC LIMIT 1`,
      [guildId]
    );
    return {
      guildId,
      name: guild.name,
      iconUrl: guildIconUrl(guild.id, guild.iconHash),
      memberCount: guild.memberCount,
      tracksPlayed: num(totals.rows[0]?.plays),
      uniqueTracks: num(totals.rows[0]?.unique_tracks),
      topTrack: top.rows[0] ? { title: top.rows[0].title, plays: num(top.rows[0].plays) } : null
    };
  }

  async logAction(entry: { guildId: string | null; actorId: string | null; action: string; detail?: string | null }): Promise<void> {
    await this.db.query('INSERT INTO audit_logs (guild_id, actor_id, action, detail) VALUES ($1, $2, $3, $4)', [
      entry.guildId,
      entry.actorId,
      entry.action,
      entry.detail ?? null
    ]);
  }

  async recentActions(guildId: string, limit = 20): Promise<Array<{ id: number; actorId: string | null; action: string; detail: string | null; createdAt: number }>> {
    const { rows } = await this.db.query<{ id: number; actor_id: string | null; action: string; detail: string | null; created_at: Date | string }>(
      'SELECT id, actor_id, action, detail, created_at FROM audit_logs WHERE guild_id = $1 ORDER BY created_at DESC LIMIT $2',
      [guildId, Math.min(100, limit)]
    );
    return rows.map((r) => ({ id: num(r.id), actorId: r.actor_id, action: r.action, detail: r.detail, createdAt: toMs(r.created_at) }));
  }

  /** Counts used by the public /api/stats endpoint (never fabricated). */
  async platformCounts(): Promise<{ guilds: number; users: number; playlists: number }> {
    const result = await this.db.query<{ guilds: number; users: number; playlists: number }>(
      `SELECT (SELECT COUNT(*)::int FROM guilds) AS guilds,
              (SELECT COUNT(*)::int FROM users) AS users,
              (SELECT COUNT(*)::int FROM playlists) AS playlists`
    );
    const row = result.rows[0];
    return { guilds: num(row?.guilds), users: num(row?.users), playlists: num(row?.playlists) };
  }
}
