import type { SqlClient } from '../client.js';
import { bool, num, nullableString, toMs } from '../sql.js';

export interface UserRow {
  id: string;
  username: string | null;
  globalName: string | null;
  avatarHash: string | null;
  isPremium: boolean;
  premiumUntil: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface UserPrefsRow {
  userId: string;
  defaultVolume: number;
  filterPresetId: string | null;
  autoplay: boolean;
  theme: string;
  updatedAt: number;
}

interface RawUser {
  id: string;
  username: string | null;
  global_name: string | null;
  avatar_hash: string | null;
  is_premium: boolean;
  premium_until: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface UpsertUserInput {
  id: string;
  username?: string | null;
  globalName?: string | null;
  avatarHash?: string | null;
}

function mapUser(row: RawUser): UserRow {
  return {
    id: row.id,
    username: row.username,
    globalName: row.global_name,
    avatarHash: row.avatar_hash,
    isPremium: bool(row.is_premium),
    premiumUntil: row.premium_until ? toMs(row.premium_until) : null,
    createdAt: toMs(row.created_at),
    updatedAt: toMs(row.updated_at)
  };
}

/** Discord CDN avatar URL from a stored avatar hash. */
export function avatarUrl(user: Pick<UserRow, 'id' | 'avatarHash'>, size = 128): string | null {
  if (!user.avatarHash) return null;
  const ext = user.avatarHash.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatarHash}.${ext}?size=${size}`;
}

export class UsersRepository {
  constructor(private readonly db: SqlClient) {}

  async upsert(input: UpsertUserInput): Promise<UserRow> {
    const { rows } = await this.db.query<RawUser>(
      `INSERT INTO users (id, username, global_name, avatar_hash)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET
         username = COALESCE(EXCLUDED.username, users.username),
         global_name = COALESCE(EXCLUDED.global_name, users.global_name),
         avatar_hash = COALESCE(EXCLUDED.avatar_hash, users.avatar_hash)
       RETURNING *`,
      [input.id, input.username ?? null, input.globalName ?? null, input.avatarHash ?? null]
    );
    return mapUser(rows[0]!);
  }

  async get(id: string): Promise<UserRow | null> {
    const { rows } = await this.db.query<RawUser>('SELECT * FROM users WHERE id = $1', [id]);
    return rows[0] ? mapUser(rows[0]) : null;
  }

  async ensure(id: string): Promise<UserRow> {
    const existing = await this.get(id);
    return existing ?? this.upsert({ id });
  }

  async setPremium(id: string, isPremium: boolean, until: Date | null = null): Promise<void> {
    await this.db.query('UPDATE users SET is_premium = $2, premium_until = $3 WHERE id = $1', [id, isPremium, until]);
  }

  async getPrefs(userId: string): Promise<UserPrefsRow> {
    await this.db.query('INSERT INTO users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [userId]);
    await this.db.query('INSERT INTO user_prefs (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [userId]);
    const { rows } = await this.db.query<{
      user_id: string;
      default_volume: number;
      filter_preset_id: string | null;
      autoplay: boolean;
      theme: string;
      updated_at: Date | string;
    }>('SELECT * FROM user_prefs WHERE user_id = $1', [userId]);
    const row = rows[0]!;
    return {
      userId: row.user_id,
      defaultVolume: num(row.default_volume),
      filterPresetId: nullableString(row.filter_preset_id),
      autoplay: bool(row.autoplay),
      theme: row.theme,
      updatedAt: toMs(row.updated_at)
    };
  }

  async updatePrefs(
    userId: string,
    patch: Partial<{ defaultVolume: number; filterPresetId: string | null; autoplay: boolean; theme: string }>
  ): Promise<UserPrefsRow> {
    await this.getPrefs(userId);
    await this.db.query(
      `UPDATE user_prefs SET
         default_volume = COALESCE($2, default_volume),
         filter_preset_id = CASE WHEN $3::boolean THEN $4 ELSE filter_preset_id END,
         autoplay = COALESCE($5, autoplay),
         theme = COALESCE($6, theme)
       WHERE user_id = $1`,
      [
        userId,
        patch.defaultVolume ?? null,
        patch.filterPresetId !== undefined,
        patch.filterPresetId ?? null,
        patch.autoplay ?? null,
        patch.theme ?? null
      ]
    );
    return this.getPrefs(userId);
  }
}
