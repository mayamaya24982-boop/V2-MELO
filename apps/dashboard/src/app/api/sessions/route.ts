import { z } from 'zod';
import { json, handler, requireUser, parseBody } from '@/lib/http';
import { getDb } from '@/lib/db';

/** Saved queue sessions (Music Session Memory). */
export const GET = handler(async () => {
  const user = await requireUser();
  return json({ sessions: await getDb().music.listSavedQueues(user.id) });
});

const restoreSchema = z.object({ id: z.string().uuid(), guildId: z.string().min(5) });

export const POST = handler(async (request) => {
  const user = await requireUser();
  const body = await parseBody(request, restoreSchema);
  const saved = await getDb().music.getSavedQueue(user.id, body.id);
  if (!saved) return json({ error: 'Saved session not found', code: 'NOT_FOUND' }, 404);
  const tracks = saved.tracks as Array<{ encoded?: string | null; info?: unknown; requester?: unknown; key?: string }>;
  return json({ tracks, record: saved.record });
});

export const DELETE = handler(async (request) => {
  const user = await requireUser();
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return json({ error: 'id required', code: 'BAD_REQUEST' }, 400);
  return json({ ok: await getDb().music.deleteSavedQueue(user.id, id) });
});
