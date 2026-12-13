import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { ProfileView } from './view';

export const metadata: Metadata = { title: 'Profile' };
export const dynamic = 'force-dynamic';

export default async function ProfilePage() {
  const session = await getSession();
  if (!session) redirect('/login?next=/profile');
  const db = getDb();
  const [user, prefs, stats, notes, bookmarks, savedQueues, favourites] = await Promise.all([
    db.users.get(session.id).catch(() => null),
    db.users.getPrefs(session.id).catch(() => null),
    db.music.stats(session.id, 'all').catch(() => null),
    db.music.notes(session.id).catch(() => []),
    db.music.listBookmarks(session.id).catch(() => []),
    db.music.listSavedQueues(session.id).catch(() => []),
    db.music.listFavourites(session.id, 100).catch(() => [])
  ]);

  return (
    <ProfileView
      session={{ id: session.id, username: session.username, displayName: session.displayName, avatar: session.avatar, isPremium: session.isPremium }}
      memberSince={user?.createdAt ?? null}
      prefs={prefs ? { defaultVolume: prefs.defaultVolume, autoplay: prefs.autoplay, filterPresetId: prefs.filterPresetId, theme: prefs.theme } : null}
      stats={stats}
      notes={notes}
      bookmarks={bookmarks}
      savedQueueCount={savedQueues.length}
      favouriteCount={favourites.length}
    />
  );
}
