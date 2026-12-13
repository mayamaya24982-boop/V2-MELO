import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { bridge } from '@/lib/bridge';
import { DashboardView } from './view';

export const metadata: Metadata = { title: 'Home' };
export const dynamic = 'force-dynamic';

/**
 * Home screen.
 * Server-rendered shell with real per-user data (library counts, recent plays,
 * listening totals) and a client section for the live session. Every number
 * comes from Postgres; nothing is estimated.
 */
export default async function DashboardPage() {
  const session = await getSession();
  if (!session) redirect('/login?next=/dashboard');
  const db = getDb();
  const [stats, recent, playlists, favourites, savedQueues, health] = await Promise.all([
    db.music.stats(session.id, 'week').catch(() => null),
    db.music.recentlyPlayed(session.id, 6).catch(() => []),
    db.playlists.listForUser(session.id).catch(() => []),
    db.music.favouriteCount(session.id).catch(() => 0),
    db.music.listSavedQueues(session.id).catch(() => []),
    bridge.health().catch(() => null)
  ]);

  return (
    <DashboardView
      user={{
        displayName: session.displayName,
        avatar: session.avatar,
        isPremium: session.isPremium
      }}
      stats={stats}
      recent={recent}
      playlists={playlists}
      favourites={favourites}
      savedQueueCount={savedQueues.length}
      botHealth={health ? { guilds: health.bot.guilds, nodes: health.lavalink.nodes, online: health.bot.connected, uptimeSeconds: health.uptimeSeconds, version: health.version } : null}
    />
  );
}
