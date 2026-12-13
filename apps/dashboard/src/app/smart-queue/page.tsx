import type { Metadata } from 'next';
import { SmartQueueView } from './view';

export const metadata: Metadata = { title: 'Smart Queue' };

export default function SmartQueuePage() {
  return <SmartQueueView />;
}
