import type { Metadata } from 'next';
import { PlayerView } from './view';

export const metadata: Metadata = { title: 'Music Player' };

export default function PlayerPage() {
  return <PlayerView />;
}
