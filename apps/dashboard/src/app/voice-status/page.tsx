import type { Metadata } from 'next';
import { VoiceStatusView } from './view';

export const metadata: Metadata = { title: 'Voice Channel Status' };

export default function VoiceStatusPage() {
  return <VoiceStatusView />;
}
