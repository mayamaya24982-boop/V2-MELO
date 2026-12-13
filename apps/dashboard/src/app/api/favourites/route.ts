import { z } from 'zod';
import { json, handler, requireUser, parseBody } from '@/lib/http';
import { getDb } from '@/lib/db';

export const GET = handler(async () => {
  const user = await requireUser();
  const db = getDb();
  const favourites = await db.music.listFavourites(user.id, 200);
  return json({ favourites });
});

const addSchema = z.object({
  trackKey: z.string().min(1),
  title: z.string().min(1),
  author: z.string().default('Unknown artist'),
  identifier: z.string().min(1),
  uri: z.string().nullish(),
  coverUrl: z.string().nullish(),
  durationMs: z.number().int().min(0).default(0),
  sourceName: z.string().nullish()
});

export const POST = handler(async (request) => {
  const user = await requireUser();
  const body = await parseBody(request, addSchema);
  await getDb().music.addFavourite(user.id, {
    trackKey: body.trackKey,
    title: body.title,
    author: body.author,
    identifier: body.identifier,
    uri: body.uri ?? null,
    coverUrl: body.coverUrl ?? null,
    durationMs: body.durationMs,
    sourceName: body.sourceName ?? null
  });
  return json({ ok: true }, 201);
});

export const DELETE = handler(async (request) => {
  const user = await requireUser();
  const trackKey = new URL(request.url).searchParams.get('trackKey');
  if (!trackKey) return json({ error: 'trackKey required', code: 'BAD_REQUEST' }, 400);
  const removed = await getDb().music.removeFavourite(user.id, trackKey);
  return json({ ok: removed });
});
