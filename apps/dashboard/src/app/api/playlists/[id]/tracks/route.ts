import { z } from 'zod';
import { json, handler, requireUser, parseBody } from '@/lib/http';
import { getDb } from '@/lib/db';

/** Playlist tracks: add / remove / reorder / shuffle. */

const trackSchema = z.object({
  title: z.string().min(1).max(300),
  author: z.string().max(200).default('Unknown artist'),
  identifier: z.string().min(1),
  uri: z.string().nullish(),
  coverUrl: z.string().nullish(),
  durationMs: z.number().int().min(0).default(0),
  sourceName: z.string().nullish()
});

const addSchema = z.object({
  tracks: z.array(trackSchema).min(1).max(100),
  index: z.number().int().min(0).optional()
});

export const POST = handler(async (request, context) => {
  const user = await requireUser();
  const { id } = await context.params;
  const body = await parseBody(request, addSchema);
  const db = getDb();
  const result = await db.playlists.addTracks(id, user.id, body.tracks, body.index);
  const detail = await db.playlists.detail(id, user.id);
  return json({ ...result, playlist: detail }, result.added ? 201 : 200);
});

const removeSchema = z.object({ trackId: z.string().min(1) });

export const DELETE = handler(async (request, context) => {
  const user = await requireUser();
  const { id } = await context.params;
  const body = await parseBody(request, removeSchema);
  const removed = await getDb().playlists.removeTrack(id, user.id, body.trackId);
  return json({ ok: removed });
});

const moveSchema = z.object({ trackId: z.string().min(1), toIndex: z.number().int().min(0) });

export const PATCH = handler(async (request, context) => {
  const user = await requireUser();
  const { id } = await context.params;
  const body = await parseBody(request, moveSchema);
  await getDb().playlists.moveTrack(id, user.id, body.trackId, body.toIndex);
  return json({ ok: true });
});

const shuffleSchema = z.object({ shuffle: z.literal(true) });

export const PUT = handler(async (request, context) => {
  const user = await requireUser();
  const { id } = await context.params;
  await parseBody(request, shuffleSchema);
  await getDb().playlists.shuffle(id, user.id);
  const detail = await getDb().playlists.detail(id, user.id);
  return json({ playlist: detail });
});
