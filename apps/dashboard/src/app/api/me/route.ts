import { json, handler } from '@/lib/http';
import { getSession, avatarUrl } from '@/lib/auth';
import { getDb } from '@/lib/db';

/** Current session + profile summary. Anonymous is a valid answer. */
export const GET = handler(async () => {
  const session = await getSession();
  if (!session) return json({ user: null });
  const db = getDb();
  const record = await db.users.get(session.id).catch(() => null);
  return json({
    user: {
      id: session.id,
      username: session.username,
      displayName: session.displayName,
      avatar: avatarUrl(session.id, record?.avatarHash ?? session.avatar ?? null, 128),
      isPremium: record?.isPremium ?? session.isPremium
    }
  });
});
