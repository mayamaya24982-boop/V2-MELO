import type { Metadata } from 'next';
import { StudioView } from './view';

export const metadata: Metadata = { title: 'Audio Studio' };

export default function StudioPage() {
  return <StudioView />;
}
