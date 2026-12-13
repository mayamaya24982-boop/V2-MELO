import { json, handler, requireUser } from '@/lib/http';
import { getDb } from '@/lib/db';

/** Listening statistics for the signed-in user (real data only). */
export const GET = handler(async (request) => {
  const user = await requireUser();
  const range = new URL(request.url).searchParams.get('range');
  const valid = ['week', 'month', 'year', 'all'] as const;
  const selected = valid.includes((range ?? '') as (typeof valid)[number]) ? (range as (typeof valid)[number]) : 'month';
  const stats = await getDb().music.stats(user.id, selected);
  return json({ stats, range: selected });
});
