import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { MeloDatabase, fromQueryable } from '@melo/db';

/**
 * Playlist repository integration tests against a real PostgreSQL engine
 * (PGlite). These cover the behaviours that must never regress:
 *  - privacy (a stranger cannot read or modify a private playlist)
 *  - duplicate detection using the bot's identity rule
 *  - contiguous, unique positions after mid-list insertion
 *  - ordering after remove / move / shuffle
 *  - export → import round-trip
 */

const SCHEMA = join(process.cwd(), 'database/migrations/0001_init.sql');
const OWNER = '900000000000000001';
const STRANGER = '900000000000000002';

let pg: PGlite;
let db: MeloDatabase;

beforeAll(async () => {
  pg = await PGlite.create();
  await pg.exec(await readFile(SCHEMA, 'utf8'));
  db = await MeloDatabase.fromClient(await fromQueryable(pg));
  // playlists.owner_id references users(id) — owners must exist, as they always
  // do in production (a user row is created on first Discord interaction).
  await db.users.upsert({ id: OWNER, username: 'owner' });
  await db.users.upsert({ id: STRANGER, username: 'stranger' });
});

afterAll(async () => {
  await pg.close();
});

async function newPlaylist(name: string) {
  return db.playlists.create({ ownerId: OWNER, name });
}

function track(n: number, source = 'youtube') {
  return {
    title: `Track ${n}`,
    author: 'Artist',
    identifier: `id-${n}`,
    uri: `https://example.com/${n}`,
    durationMs: 60_000,
    sourceName: source
  };
}

describe('playlist repository', () => {
  it('keeps private playlists private', async () => {
    const playlist = await newPlaylist('private one');
    await expect(db.playlists.detail(playlist.id, STRANGER)).rejects.toThrow(/private|Forbidden/i);
    await expect(db.playlists.addTracks(playlist.id, STRANGER, [track(1)])).rejects.toThrow(/owner|collaborator|Forbidden/i);
    await expect(db.playlists.delete(playlist.id, STRANGER)).rejects.toThrow(/owner|Forbidden/i);
  });

  it('allows public playlists to be read but not edited', async () => {
    const playlist = await db.playlists.create({ ownerId: OWNER, name: 'public one', isPublic: true });
    const detail = await db.playlists.detail(playlist.id, STRANGER);
    expect(detail.isOwner).toBe(false);
    await expect(db.playlists.addTracks(playlist.id, STRANGER, [track(2)])).rejects.toThrow();
  });

  it('reports duplicates instead of inserting them twice', async () => {
    const playlist = await newPlaylist('dedupe');
    const first = await db.playlists.addTracks(playlist.id, OWNER, [track(1), track(2)]);
    expect(first).toMatchObject({ added: 2, duplicates: 0, overLimit: 0, skipped: 0 });
    const second = await db.playlists.addTracks(playlist.id, OWNER, [track(2), track(3)]);
    expect(second).toMatchObject({ added: 1, duplicates: 1, overLimit: 0, skipped: 1 });
    const detail = await db.playlists.detail(playlist.id, OWNER);
    expect(detail.tracks.map((t) => t.identifier)).toEqual(['id-1', 'id-2', 'id-3']);
  });

  it('treats the same identifier from another source as a distinct track', async () => {
    const playlist = await newPlaylist('sources');
    await db.playlists.addTracks(playlist.id, OWNER, [track(7, 'youtube')]);
    const result = await db.playlists.addTracks(playlist.id, OWNER, [track(7, 'soundcloud')]);
    expect(result.added).toBe(1);
    const detail = await db.playlists.detail(playlist.id, OWNER);
    expect(detail.tracks).toHaveLength(2);
  });

  it('keeps positions contiguous and unique after mid-list insertion', async () => {
    const playlist = await newPlaylist('positions');
    await db.playlists.addTracks(playlist.id, OWNER, [track(1), track(2), track(3)]);
    await db.playlists.addTracks(playlist.id, OWNER, [track(99)], 1);
    const detail = await db.playlists.detail(playlist.id, OWNER);
    expect(detail.tracks.map((t) => t.identifier)).toEqual(['id-1', 'id-99', 'id-2', 'id-3']);
    expect(detail.tracks.map((t) => t.position)).toEqual([0, 1, 2, 3]);

    await db.playlists.addTracks(playlist.id, OWNER, [track(100)], 0);
    const after = await db.playlists.detail(playlist.id, OWNER);
    expect(after.tracks.map((t) => t.identifier)).toEqual(['id-100', 'id-1', 'id-99', 'id-2', 'id-3']);
    expect(after.tracks.map((t) => t.position)).toEqual([0, 1, 2, 3, 4]);
  });

  it('re-numbers positions after removing a track', async () => {
    const playlist = await newPlaylist('removal');
    await db.playlists.addTracks(playlist.id, OWNER, [track(1), track(2), track(3)]);
    const detail = await db.playlists.detail(playlist.id, OWNER);
    const removed = await db.playlists.removeTrack(playlist.id, OWNER, detail.tracks[1]!.id);
    expect(removed).toBe(true);
    const after = await db.playlists.detail(playlist.id, OWNER);
    expect(after.tracks.map((t) => t.identifier)).toEqual(['id-1', 'id-3']);
    expect(after.tracks.map((t) => t.position)).toEqual([0, 1]);
  });

  it('moves and shuffles without losing tracks', async () => {
    const playlist = await newPlaylist('reorder');
    await db.playlists.addTracks(playlist.id, OWNER, [track(1), track(2), track(3), track(4)]);
    const detail = await db.playlists.detail(playlist.id, OWNER);
    await db.playlists.moveTrack(playlist.id, OWNER, detail.tracks[3]!.id, 0);
    const moved = await db.playlists.detail(playlist.id, OWNER);
    expect(moved.tracks[0]!.identifier).toBe('id-4');

    await db.playlists.shuffle(playlist.id, OWNER, () => 0.5);
    const shuffled = await db.playlists.detail(playlist.id, OWNER);
    expect(shuffled.tracks.map((t) => t.identifier).sort()).toEqual(['id-1', 'id-2', 'id-3', 'id-4']);
    expect(shuffled.tracks.map((t) => t.position)).toEqual([0, 1, 2, 3]);
  });

  it('round-trips export → import as a new playlist', async () => {
    const playlist = await newPlaylist('original');
    await db.playlists.addTracks(playlist.id, OWNER, [track(1), track(2)]);
    const exported = await db.playlists.exportPlaylist(playlist.id, OWNER);
    expect(exported.playlist.tracks).toHaveLength(2);

    const imported = await db.playlists.importPlaylist(OWNER, {
      name: exported.playlist.name,
      tracks: exported.playlist.tracks.map((t) => ({
        title: t.title,
        author: t.author,
        identifier: t.identifier,
        durationMs: t.durationMs,
        sourceName: t.sourceName
      }))
    });
    expect(imported.name).toBe('original (imported)');
    const detail = await db.playlists.detail(imported.id, OWNER);
    expect(detail.tracks.map((t) => t.identifier)).toEqual(['id-1', 'id-2']);
  });

  it('enforces the per-user playlist cap', async () => {
    const limited = await MeloDatabase.fromClient(await fromQueryable(pg), { maxTracks: 1000, maxPerUser: 1 });
    const userId = '900000000000000077';
    await limited.users.upsert({ id: userId, username: 'capped' });
    await limited.playlists.create({ ownerId: userId, name: 'only one' });
    await expect(limited.playlists.create({ ownerId: userId, name: 'second' })).rejects.toThrow(/limit/i);
  });

  it('flags playlist health issues without mutating data', async () => {
    const playlist = await newPlaylist('health');
    await db.playlists.addTracks(playlist.id, OWNER, [
      { ...track(1), title: 'Song [Deleted Video]', durationMs: 0 },
      track(2)
    ]);
    const health = await db.playlists.health(playlist.id, OWNER);
    expect(health.issues.length).toBeGreaterThan(0);
    const detail = await db.playlists.detail(playlist.id, OWNER);
    expect(detail.tracks).toHaveLength(2);
  });
});
