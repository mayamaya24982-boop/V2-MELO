'use client';

import Link from 'next/link';
import { AlertTriangle, RotateCcw } from 'lucide-react';

/** Global error boundary for the dashboard routes. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="melo-shell grid min-h-screen place-items-center px-4">
      <div className="glass w-full max-w-md p-7 text-center">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-rose-500/12 text-rose-300">
          <AlertTriangle size={26} />
        </div>
        <h1 className="mt-4 text-lg font-bold text-white">Something broke</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-muted)]">
          This page hit an unexpected error. The details were logged server-side — nothing was lost.
        </p>
        {error.digest ? <p className="mt-2 font-mono text-[10px] text-[var(--color-dim)]">ref {error.digest}</p> : null}
        <div className="mt-5 flex items-center justify-center gap-2">
          <button type="button" onClick={reset} className="btn btn-primary text-[13px]">
            <RotateCcw size={14} /> Try again
          </button>
          <Link href="/dashboard" className="btn btn-ghost text-[13px]">
            Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
