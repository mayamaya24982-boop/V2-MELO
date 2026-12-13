import { z } from 'zod';
import { json, handler, requireUser, parseBody } from '@/lib/http';
import { getDb } from '@/lib/db';

/** Single playlist: read (owner/public) update (owner/collab) delete (owner). */

export const GET = handler(async (_request, context) => {
  const user = await requireUser();
  const { id } = await context.params;
  const detail = await getDb().playlists.detail(id, user.id);
  return json({ playlist: detail });
});

const patchSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).nullish(),
  isPublic: z.boolean().optional(),
  isCollaborative: z.boolean().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(),
  artworkUrl: z.string().url().nullish()
});

export const PATCH = handler(async (request, context) => {
  const user = await requireUser();
  const { id } = await context.params;
  const body = await parseBody(request, patchSchema);
  const db = getDb();
  let playlist = body.name ? await db.playlists.rename(id, user.id, body.name) : await db.playlists.get(id);
  if (!playlist) return json({ error: 'Playlist not found', code: 'NOT_FOUND' }, 404);
  if (
    body.description !== undefined ||
    body.isPublic !== undefined ||
    body.isCollaborative !== undefined ||
    body.color !== undefined ||
    body.artworkUrl !== undefined
  ) {
    playlist = await db.playlists.updateMeta(id, user.id, {
      // `undefined` keeps a field, explicit `null` clears it
      description: body.description === undefined ? undefined : body.description,
      isPublic: body.isPublic,
      isCollaborative: body.isCollaborative,
      color: body.color === undefined ? undefined : body.color,
      artworkUrl: body.artworkUrl === undefined ? undefined : body.artworkUrl
    });
  }
  return json({ playlist });
});

export const DELETE = handler(async (_request, context) => {
  const user = await requireUser();
  const { id } = await context.params;
  await getDb().playlists.delete(id, user.id);
  return json({ ok: true });
});
