import { z } from 'zod';
import { json, handler, requireUser, parseBody, ApiValidationError } from '@/lib/http';
import { getDb } from '@/lib/db';

export const GET = handler(async () => {
  const user = await requireUser();
  const [bookmarks, notes] = await Promise.all([getDb().music.listBookmarks(user.id), getDb().music.notes(user.id)]);
  return json({ bookmarks, notes });
});

const bookmarkSchema = z.object({
  title: z.string().min(1),
  author: z.string().default('Unknown artist'),
  identifier: z.string().min(1),
  uri: z.string().nullish(),
  positionMs: z.number().int().min(0).default(0),
  note: z.string().max(500).nullish()
});

export const POST = handler(async (request) => {
  const user = await requireUser();
  const body = await parseBody(request, bookmarkSchema);
  const bookmark = await getDb().music.addBookmark({
    userId: user.id,
    title: body.title,
    author: body.author,
    identifier: body.identifier,
    uri: body.uri ?? null,
    positionMs: body.positionMs,
    note: body.note ?? null
  });
  return json({ bookmark }, 201);
});

export const DELETE = handler(async (request) => {
  const user = await requireUser();
  const id = new URL(request.url).searchParams.get('id');
  if (!id) throw new ApiValidationError('id is required');
  return json({ ok: await getDb().music.deleteBookmark(user.id, id) });
});
