import type { Metadata } from 'next';
import { NowPlayingView } from './view';

export const metadata: Metadata = { title: 'Now Playing' };

export default function NowPlayingPage() {
  return <NowPlayingView />;
}
