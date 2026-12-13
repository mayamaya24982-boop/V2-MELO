import { z } from 'zod';
import { json, handler, requireUser, parseBody } from '@/lib/http';
import { getDb } from '@/lib/db';

export const GET = handler(async () => {
  const user = await requireUser();
  return json({ notes: await getDb().music.notes(user.id) });
});

const noteSchema = z.object({
  trackKey: z.string().min(1),
  title: z.string().min(1),
  author: z.string().default('Unknown artist'),
  note: z.string().min(1).max(2000)
});

export const POST = handler(async (request) => {
  const user = await requireUser();
  const body = await parseBody(request, noteSchema);
  const note = await getDb().music.upsertNote({ userId: user.id, ...body });
  return json({ note }, 201);
});

export const DELETE = handler(async (request) => {
  const user = await requireUser();
  const trackKey = new URL(request.url).searchParams.get('trackKey');
  if (!trackKey) return json({ error: 'trackKey required', code: 'BAD_REQUEST' }, 400);
  return json({ ok: await getDb().music.deleteNote(user.id, trackKey) });
});
