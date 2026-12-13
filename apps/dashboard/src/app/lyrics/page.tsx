import type { Metadata } from 'next';
import { LyricsView } from './view';

export const metadata: Metadata = { title: 'Lyrics' };

export default function LyricsPage() {
  return <LyricsView />;
}
