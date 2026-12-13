import type { Metadata } from 'next';
import { SupportView } from './view';

export const metadata: Metadata = { title: 'Support' };

export default function SupportPage() {
  return <SupportView />;
}
