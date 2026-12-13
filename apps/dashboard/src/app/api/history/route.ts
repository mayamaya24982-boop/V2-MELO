import { json, handler, requireUser, paginationFrom, ApiValidationError } from '@/lib/http';
import { getDb } from '@/lib/db';

/** Personal listening history. Scoped to the session user only. */
export const GET = handler(async (request) => {
  const user = await requireUser();
  const url = new URL(request.url);
  const { page, pageSize } = paginationFrom(url, { pageSize: 12 });
  const query = url.searchParams.get('q') ?? undefined;
  const db = getDb();
  const { items, total } = await db.music.history(user.id, page, pageSize, query);
  return json({ items, total, page, pageSize, hasMore: (page + 1) * pageSize < total });
});

export const DELETE = handler(async (request) => {
  const user = await requireUser();
  const url = new URL(request.url);
  if (url.searchParams.get('scope') !== 'all') {
    throw new ApiValidationError('Refusing to delete without ?scope=all');
  }
  const removed = await getDb().music.clearHistory(user.id);
  return json({ removed });
});
