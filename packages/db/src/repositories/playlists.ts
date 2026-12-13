import type { PlaylistDetail, PlaylistRecord, PlaylistTrackRecord } from '@melo/shared';
import type { SqlClient } from '../client.js';
import { ConflictError, ForbiddenError, NotFoundError, bool, clampInt, num, nullableString, toMs } from '../sql.js';

interface RawPlaylist {
  id: string;
  owner_id: string;
  guild_id: string | null;
  name: string;
  description: string | null;
  artwork_url: string | null;
  color: string | null;
  is_public: boolean;
  is_collaborative: boolean;
  track_count?: number | string | null;
  total_duration_ms?: number | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  owner_name?: string | null;
}

interface RawPlaylistTrack {
  id: string;
  playlist_id: string;
  position: number;
  title: string;
  author: string;
  identifier: string;
  uri: string | null;
  cover_url: string | null;
  duration_ms: number | string;
  source_name: string | null;
  added_by: string;
  added_at: Date | string;
}

function mapPlaylist(row: RawPlaylist): PlaylistRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    guildId: row.guild_id,
    name: row.name,
    description: row.description,
    artworkUrl: row.artwork_url,
    color: row.color,
    isPublic: bool(row.is_public),
    isCollaborative: bool(row.is_collaborative),
    trackCount: num(row.track_count),
    totalDurationMs: num(row.total_duration_ms),
    createdAt: toMs(row.created_at),
    updatedAt: toMs(row.updated_at)
  };
}

function mapTrack(row: RawPlaylistTrack): PlaylistTrackRecord {
  return {
    id: row.id,
    playlistId: row.playlist_id,
    position: num(row.position),
    title: row.title,
    author: row.author,
    identifier: row.identifier,
    uri: row.uri,
    coverUrl: row.cover_url,
    durationMs: num(row.duration_ms),
    sourceName: row.source_name,
    addedBy: row.added_by,
    addedAt: toMs(row.added_at)
  };
}

export interface NewTrackInput {
  title: string;
  author: string;
  identifier: string;
  uri?: string | null;
  coverUrl?: string | null;
  durationMs?: number;
  sourceName?: string | null;
}

/** Temporary position used while inserting; rows are re-numbered in the same transaction. */
/** Offset applied before final re-numbering so in-progress updates cannot collide. */
const POSITION_OFFSET = 1_000_000;

const PLAYLIST_SELECT = `
  SELECT p.*,
    (SELECT COUNT(*)::int FROM playlist_tracks t WHERE t.playlist_id = p.id) AS track_count,
    (SELECT COALESCE(SUM(t.duration_ms), 0)::bigint FROM playlist_tracks t WHERE t.playlist_id = p.id) AS total_duration_ms,
    u.global_name AS owner_name
  FROM playlists p
  LEFT JOIN users u ON u.id = p.owner_id
`;

export class PlaylistsRepository {
  constructor(
    private readonly db: SqlClient,
    private readonly limits: { maxTracks: number; maxPerUser: number } = { maxTracks: 1000, maxPerUser: 100 }
  ) {}

  /** All playlists a user may see: their own + public ones from the same guild/library. */
  async listForUser(userId: string, options: { includePublic?: boolean; guildId?: string; query?: string } = {}): Promise<PlaylistRecord[]> {
    const params: unknown[] = [userId];
    let where = 'p.owner_id = $1';
    if (options.includePublic) {
      where = '(p.owner_id = $1 OR p.is_public = TRUE)';
    }
    if (options.guildId) {
      params.push(options.guildId);
      where += ` AND (p.guild_id IS NULL OR p.guild_id = $${params.length})`;
    }
    if (options.query) {
      params.push(`%${options.query.toLowerCase()}%`);
      where += ` AND (LOWER(p.name) LIKE $${params.length} OR LOWER(COALESCE(p.description, '')) LIKE $${params.length})`;
    }
    const { rows } = await this.db.query<RawPlaylist>(`${PLAYLIST_SELECT} WHERE ${where} ORDER BY p.updated_at DESC LIMIT 200`, params);
    return rows.map(mapPlaylist);
  }

  async get(id: string): Promise<PlaylistRecord | null> {
    const { rows } = await this.db.query<RawPlaylist>(`${PLAYLIST_SELECT} WHERE p.id = $1`, [id]);
    return rows[0] ? mapPlaylist(rows[0]) : null;
  }

  private async assertAccess(playlistId: string, userId: string, needEdit: boolean): Promise<PlaylistRecord> {
    const playlist = await this.get(playlistId);
    if (!playlist) throw new NotFoundError('Playlist', playlistId);
    const isOwner = playlist.ownerId === userId;
    let canEdit = isOwner;
    if (!canEdit && playlist.isCollaborative) {
      const { rows } = await this.db.query<{ can_edit: boolean }>(
        'SELECT can_edit FROM playlist_collaborators WHERE playlist_id = $1 AND user_id = $2',
        [playlistId, userId]
      );
      canEdit = rows[0] ? bool(rows[0].can_edit) : false;
    }
    if (needEdit && !canEdit) throw new ForbiddenError('Only the owner or a collaborator can modify this playlist');
    if (!needEdit && !canEdit && !playlist.isPublic) throw new ForbiddenError('This playlist is private');
    return playlist;
  }

  async detail(id: string, userId: string): Promise<PlaylistDetail> {
    const playlist = await this.assertAccess(id, userId, false);
    const { rows } = await this.db.query<RawPlaylistTrack>('SELECT * FROM playlist_tracks WHERE playlist_id = $1 ORDER BY position ASC', [id]);
    return {
      ...playlist,
      tracks: rows.map(mapTrack),
      isOwner: playlist.ownerId === userId
    };
  }

  async create(input: {
    ownerId: string;
    name: string;
    description?: string | null;
    guildId?: string | null;
    isPublic?: boolean;
    isCollaborative?: boolean;
    color?: string | null;
    artworkUrl?: string | null;
  }): Promise<PlaylistRecord> {
    const count = await this.db.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM playlists WHERE owner_id = $1', [input.ownerId]);
    if (num(count.rows[0]?.count) >= this.limits.maxPerUser) {
      throw new ConflictError(`You have reached the limit of ${this.limits.maxPerUser} playlists`);
    }
    const name = input.name.trim();
    if (!name || name.length > 100) throw new ConflictError('Playlist name must be 1-100 characters');
    const { rows } = await this.db.query<RawPlaylist>(
      `INSERT INTO playlists (owner_id, guild_id, name, description, is_public, is_collaborative, color, artwork_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [input.ownerId, input.guildId ?? null, name, input.description ?? null, input.isPublic ?? false, input.isCollaborative ?? false, input.color ?? null, input.artworkUrl ?? null]
    );
    return mapPlaylist({ ...rows[0]!, track_count: 0, total_duration_ms: 0 });
  }

  async rename(id: string, userId: string, name: string): Promise<PlaylistRecord> {
    await this.assertAccess(id, userId, true);
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 100) throw new ConflictError('Playlist name must be 1-100 characters');
    await this.db.query('UPDATE playlists SET name = $2 WHERE id = $1', [id, trimmed]);
    return (await this.get(id))!;
  }

  async updateMeta(
    id: string,
    userId: string,
    patch: Partial<{ description: string | null; isPublic: boolean; isCollaborative: boolean; color: string | null; artworkUrl: string | null }>
  ): Promise<PlaylistRecord> {
    const playlist = await this.assertAccess(id, userId, true);
    if (playlist.ownerId !== userId && (patch.isPublic !== undefined || patch.isCollaborative !== undefined)) {
      throw new ForbiddenError('Only the owner can change visibility settings');
    }
    await this.db.query(
      `UPDATE playlists SET
        description = CASE WHEN $2::boolean THEN $3 ELSE description END,
        is_public = COALESCE($4, is_public),
        is_collaborative = COALESCE($5, is_collaborative),
        color = CASE WHEN $6::boolean THEN $7 ELSE color END,
        artwork_url = CASE WHEN $8::boolean THEN $9 ELSE artwork_url END
      WHERE id = $1`,
      [
        id,
        patch.description !== undefined,
        patch.description ?? null,
        patch.isPublic ?? null,
        patch.isCollaborative ?? null,
        patch.color !== undefined,
        patch.color ?? null,
        patch.artworkUrl !== undefined,
        patch.artworkUrl ?? null
      ]
    );
    return (await this.get(id))!;
  }

  async delete(id: string, userId: string): Promise<void> {
    const playlist = await this.get(id);
    if (!playlist) throw new NotFoundError('Playlist', id);
    if (playlist.ownerId !== userId) throw new ForbiddenError('Only the owner can delete this playlist');
    await this.db.query('DELETE FROM playlists WHERE id = $1', [id]);
  }

  async duplicate(id: string, userId: string, newName?: string): Promise<PlaylistRecord> {
    const source: PlaylistDetail = await this.detail(id, userId);
    const copy = await this.create({
      ownerId: userId,
      name: newName?.trim() || `${source.name} (copy)`,
      description: source.description,
      guildId: source.guildId,
      isPublic: false,
      color: source.color,
      artworkUrl: source.artworkUrl
    });
    await this.addTracks(
      copy.id,
      userId,
      source.tracks.map((t) => ({
        title: t.title,
        author: t.author,
        identifier: t.identifier,
        uri: t.uri,
        coverUrl: t.coverUrl,
        durationMs: t.durationMs,
        sourceName: t.sourceName
      }))
    );
    return (await this.get(copy.id))!;
  }

  /**
   * Append or insert tracks.
   *
   * Dedupe rule matches the bot: identity = `sourceName:identifier`. Existing
   * tracks are reported as `duplicates`, tracks beyond the playlist cap as
   * `overLimit` — nothing is silently dropped.
   *
   * Positions are rebuilt in two phases (shift everything up by a large
   * offset, then assign the final contiguous 0..n-1) so the
   * `UNIQUE (playlist_id, position)` index can never be violated by an
   * in-progress UPDATE.
   */
  async addTracks(
    playlistId: string,
    userId: string,
    tracks: NewTrackInput[],
    index?: number
  ): Promise<{ added: number; skipped: number; duplicates: number; overLimit: number }> {
    await this.assertAccess(playlistId, userId, true);
    if (!tracks.length) return { added: 0, skipped: 0, duplicates: 0, overLimit: 0 };
    return this.db.withTransaction(async (tx) => {
      const existing = await tx.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM playlist_tracks WHERE playlist_id = $1', [
        playlistId
      ]);
      const currentCount = num(existing.rows[0]?.count);
      const room = this.limits.maxTracks - currentCount;
      if (room <= 0) throw new ConflictError(`Playlist is full (max ${this.limits.maxTracks} tracks)`);

      const identity = await tx.query<{ identifier: string; source_name: string | null }>(
        'SELECT identifier, source_name FROM playlist_tracks WHERE playlist_id = $1',
        [playlistId]
      );
      const seen = new Set(identity.rows.map((row) => `${row.source_name ?? 'unknown'}:${row.identifier}`));
      const unique: NewTrackInput[] = [];
      let duplicates = 0;
      for (const track of tracks) {
        const key = `${track.sourceName ?? 'unknown'}:${track.identifier}`;
        if (seen.has(key)) {
          duplicates += 1;
          continue;
        }
        seen.add(key);
        unique.push(track);
      }
      const accepted = unique.slice(0, Math.max(0, room));
      const overLimit = unique.length - accepted.length;
      const skipped = duplicates + overLimit;
      if (!accepted.length) return { added: 0, skipped, duplicates, overLimit };

      const insertAt = index === undefined ? currentCount : clampInt(index, 0, currentCount);

      // 1) read existing ordering
      const existingRows = await tx.query<{ id: string; position: number }>(
        'SELECT id, position FROM playlist_tracks WHERE playlist_id = $1 ORDER BY position ASC',
        [playlistId]
      );
      const order = existingRows.rows.map((row) => row.id);

      // 2) insert new rows far outside the used position range (unique, collision-free)
      const newIds: string[] = [];
      for (let i = 0; i < accepted.length; i += 1) {
        const track = accepted[i]!;
        const inserted = await tx.query<{ id: string }>(
          `INSERT INTO playlist_tracks (playlist_id, position, title, author, identifier, uri, cover_url, duration_ms, source_name, added_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [
            playlistId,
            POSITION_OFFSET + i,
            track.title,
            track.author,
            track.identifier,
            track.uri ?? null,
            track.coverUrl ?? null,
            track.durationMs ?? 0,
            track.sourceName ?? null,
            userId
          ]
        );
        newIds.push(inserted.rows[0]!.id);
      }

      // 3) splice them into the desired order, then re-number contiguously.
      //    Postgres checks UNIQUE per row, so a direct re-number can transiently
      //    collide. Move every row to a disjoint range first, then assign the
      //    final positions — both inside the same transaction.
      order.splice(insertAt, 0, ...newIds);
      await tx.query('UPDATE playlist_tracks SET position = position + $2 WHERE playlist_id = $1', [playlistId, POSITION_OFFSET * 2]);
      await tx.query(
        `UPDATE playlist_tracks t SET position = ordered.new_pos
         FROM (SELECT id, (ordinality - 1)::int AS new_pos FROM unnest($2::uuid[]) WITH ORDINALITY AS u(id, ordinality)) ordered
         WHERE t.id = ordered.id AND t.playlist_id = $1`,
        [playlistId, order]
      );

      await tx.query('UPDATE playlists SET updated_at = now() WHERE id = $1', [playlistId]);
      return { added: accepted.length, skipped, duplicates, overLimit };
    });
  }

  async removeTrack(playlistId: string, userId: string, trackId: string): Promise<boolean> {
    await this.assertAccess(playlistId, userId, true);
    return this.db.withTransaction(async (tx) => {
      const { rowCount } = await tx.query('DELETE FROM playlist_tracks WHERE id = $1 AND playlist_id = $2', [trackId, playlistId]);
      await tx.query(
        `UPDATE playlist_tracks t SET position = r.new_pos
         FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY position) - 1 AS new_pos FROM playlist_tracks WHERE playlist_id = $1) r
         WHERE t.id = r.id AND t.playlist_id = $1 AND t.position <> r.new_pos`,
        [playlistId]
      );
      await tx.query('UPDATE playlists SET updated_at = now() WHERE id = $1', [playlistId]);
      return (rowCount ?? 0) > 0;
    });
  }

  async moveTrack(playlistId: string, userId: string, trackId: string, toIndex: number): Promise<void> {
    await this.assertAccess(playlistId, userId, true);
    await this.db.withTransaction(async (tx) => {
      const { rows } = await tx.query<{ id: string; position: number }>(
        'SELECT id, position FROM playlist_tracks WHERE playlist_id = $1 ORDER BY position',
        [playlistId]
      );
      const fromIndex = rows.findIndex((r) => r.id === trackId);
      if (fromIndex === -1) throw new NotFoundError('Playlist track', trackId);
      const target = clampInt(toIndex, 0, rows.length - 1);
      const reordered = [...rows];
      const [moved] = reordered.splice(fromIndex, 1);
      reordered.splice(target, 0, moved!);
      for (let i = 0; i < reordered.length; i += 1) {
        // two-phase to avoid unique(position) conflicts
        await tx.query('UPDATE playlist_tracks SET position = position + 10000 WHERE id = $1', [reordered[i]!.id]);
      }
      for (let i = 0; i < reordered.length; i += 1) {
        await tx.query('UPDATE playlist_tracks SET position = $2 WHERE id = $1', [reordered[i]!.id, i]);
      }
      await tx.query('UPDATE playlists SET updated_at = now() WHERE id = $1', [playlistId]);
    });
  }

  async shuffle(playlistId: string, userId: string, rng: () => number = Math.random): Promise<void> {
    await this.assertAccess(playlistId, userId, true);
    const { rows: trackRows } = await this.db.query<{ id: string }>('SELECT id FROM playlist_tracks WHERE playlist_id = $1 ORDER BY position', [playlistId]);
    const ids = trackRows.map((t) => t.id);
    for (let i = ids.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    }
    await this.db.withTransaction(async (tx) => {
      for (let i = 0; i < ids.length; i += 1) {
        await tx.query('UPDATE playlist_tracks SET position = $2 + 10000 WHERE id = $1', [ids[i]!, i]);
      }
      for (let i = 0; i < ids.length; i += 1) {
        await tx.query('UPDATE playlist_tracks SET position = $2 WHERE id = $1', [ids[i]!, i]);
      }
    });
  }

  async addCollaborator(playlistId: string, ownerId: string, collaboratorId: string, canEdit = true): Promise<void> {
    const playlist = await this.get(playlistId);
    if (!playlist) throw new NotFoundError('Playlist', playlistId);
    if (playlist.ownerId !== ownerId) throw new ForbiddenError('Only the owner can manage collaborators');
    await this.db.query('INSERT INTO users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [collaboratorId]);
    await this.db.query(
      `INSERT INTO playlist_collaborators (playlist_id, user_id, can_edit) VALUES ($1, $2, $3)
       ON CONFLICT (playlist_id, user_id) DO UPDATE SET can_edit = EXCLUDED.can_edit`,
      [playlistId, collaboratorId, canEdit]
    );
    await this.db.query('UPDATE playlists SET is_collaborative = TRUE WHERE id = $1', [playlistId]);
  }

  async removeCollaborator(playlistId: string, ownerId: string, collaboratorId: string): Promise<void> {
    const playlist = await this.get(playlistId);
    if (!playlist) throw new NotFoundError('Playlist', playlistId);
    if (playlist.ownerId !== ownerId) throw new ForbiddenError('Only the owner can manage collaborators');
    await this.db.query('DELETE FROM playlist_collaborators WHERE playlist_id = $1 AND user_id = $2', [playlistId, collaboratorId]);
  }

  async collaborators(playlistId: string): Promise<Array<{ userId: string; canEdit: boolean }>> {
    const { rows } = await this.db.query<{ user_id: string; can_edit: boolean }>(
      'SELECT user_id, can_edit FROM playlist_collaborators WHERE playlist_id = $1',
      [playlistId]
    );
    return rows.map((r) => ({ userId: r.user_id, canEdit: bool(r.can_edit) }));
  }

  /** Export the raw playlist payload used by /playlist export + JSON backups. */
  async exportPlaylist(id: string, userId: string): Promise<{ playlist: PlaylistDetail }> {
    return { playlist: await this.detail(id, userId) };
  }

  async importPlaylist(
    userId: string,
    payload: { name: string; description?: string | null; tracks: NewTrackInput[]; guildId?: string | null; isPublic?: boolean }
  ): Promise<PlaylistRecord> {
    let name = payload.name.trim() || 'Imported playlist';
    const existing = await this.listForUser(userId);
    if (existing.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      name = `${name} (imported)`;
    }
    const playlist = await this.create({
      ownerId: userId,
      name,
      description: payload.description ?? null,
      guildId: payload.guildId ?? null,
      isPublic: payload.isPublic ?? false
    });
    if (payload.tracks.length) await this.addTracks(playlist.id, userId, payload.tracks);
    return (await this.get(playlist.id))!;
  }

  /** Playlist health: detect tracks whose metadata suggests removal/deletion. */
  async health(id: string, userId: string): Promise<{ playlist: PlaylistRecord; issues: Array<{ trackId: string; title: string; reason: string }> }> {
    const detail = await this.detail(id, userId);
    const issues: Array<{ trackId: string; title: string; reason: string }> = [];
    for (const track of detail.tracks) {
      if (track.durationMs <= 0) issues.push({ trackId: track.id, title: track.title, reason: 'duration unavailable' });
      else if (/(deleted|private|unavailable|removed)/i.test(track.title)) issues.push({ trackId: track.id, title: track.title, reason: 'title suggests removal' });
    }
    return { playlist: detail, issues };
  }

  /** Used by the dashboard "Recently played" playlist pseudo-entry. */
  async countForUser(userId: string): Promise<number> {
    const { rows } = await this.db.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM playlists WHERE owner_id = $1', [userId]);
    return num(rows[0]?.count);
  }

  async artworkUrl(playlist: PlaylistRecord): Promise<string | null> {
    return playlist.artworkUrl ? nullableString(playlist.artworkUrl) : null;
  }
}
