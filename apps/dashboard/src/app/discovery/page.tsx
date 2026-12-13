import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DiscoveryView } from './view';

export const metadata: Metadata = { title: 'Discovery' };

export default function DiscoveryPage() {
  return (
    <Suspense fallback={<div className="melo-shell skeleton min-h-[400px]" />}>
      <DiscoveryView />
    </Suspense>
  );
}
