import type { Metadata } from 'next';
import { EqualizerView } from './view';

export const metadata: Metadata = { title: 'Equalizer' };

export default function EqualizerPage() {
  return <EqualizerView />;
}
