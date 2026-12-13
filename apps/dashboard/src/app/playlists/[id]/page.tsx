import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getDb } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { PlaylistDetailView } from './view';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const playlist = await getDb().playlists.get(id);
    return { title: playlist?.name ?? 'Playlist' };
  } catch {
    return { title: 'Playlist' };
  }
}

export default async function PlaylistDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect(`/login?next=/playlists/${id}`);
  const detail = await getDb()
    .playlists.detail(id, session.id)
    .catch(() => null);
  if (!detail) notFound();
  return <PlaylistDetailView initial={detail} />;
}
