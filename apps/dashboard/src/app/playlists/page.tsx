import type { Metadata } from 'next';
import { PlaylistsView } from './view';

export const metadata: Metadata = { title: 'Playlists' };

export default function PlaylistsPage() {
  return <PlaylistsView />;
}
