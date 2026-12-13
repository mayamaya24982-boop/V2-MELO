'use client';

import clsx from 'clsx';
import Image from 'next/image';
import Link from 'next/link';
import { AlertTriangle, Check, Disc3, Loader2, Music2, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';

/** MELO UI primitives — every page composes from these. */

export function Card({ children, className, glow }: { children: ReactNode; className?: string; glow?: boolean }) {
  return <section className={clsx('glass p-5', glow && 'glow-ring', className)}>{children}</section>;
}

export function SectionTitle({ icon, title, subtitle, action }: { icon?: ReactNode; title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-white">
          {icon}
          {title}
        </h2>
        {subtitle ? <p className="mt-0.5 text-xs text-[var(--color-muted)]">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Badge({ children, tone = 'violet', className }: { children: ReactNode; tone?: 'violet' | 'green' | 'yellow' | 'red' | 'neutral' | 'blue'; className?: string }) {
  const tones: Record<string, string> = {
    violet: 'bg-violet-500/15 text-violet-200 border-violet-400/25',
    green: 'bg-emerald-500/12 text-emerald-300 border-emerald-400/25',
    yellow: 'bg-amber-500/12 text-amber-300 border-amber-400/25',
    red: 'bg-rose-500/12 text-rose-300 border-rose-400/25',
    neutral: 'bg-white/5 text-zinc-300 border-white/10',
    blue: 'bg-sky-500/12 text-sky-300 border-sky-400/25'
  };
  return <span className={clsx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium', tones[tone], className)}>{children}</span>;
}

export function StatTile({ label, value, hint, icon, accent }: { label: string; value: string; hint?: string; icon?: ReactNode; accent?: boolean }) {
  return (
    <div className={clsx('glass-soft card-hover flex items-center gap-3 p-4', accent && 'glow-ring')}>
      <div className={clsx('grid h-11 w-11 shrink-0 place-items-center rounded-xl', accent ? 'brand-gradient text-[#0b0b12]' : 'bg-white/5 text-violet-300')}>{icon}</div>
      <div className="min-w-0">
        <p className="truncate text-[11px] uppercase tracking-[0.14em] text-[var(--color-dim)]">{label}</p>
        <p className="truncate text-xl font-semibold text-white">{value}</p>
        {hint ? <p className="truncate text-[11px] text-[var(--color-muted)]">{hint}</p> : null}
      </div>
    </div>
  );
}

export function Artwork({ src, alt, size = 40, rounded = 'rounded-lg', className }: { src?: string | null; alt: string; size?: number; rounded?: string; className?: string }) {
  if (!src) {
    return (
      <div
        className={clsx('grid shrink-0 place-items-center border border-violet-400/20 bg-gradient-to-br from-violet-500/25 to-fuchsia-500/10 text-violet-200', rounded, className)}
        style={{ width: size, height: size }}
        aria-label={alt}
        role="img"
      >
        <Music2 size={Math.max(14, size * 0.4)} />
      </div>
    );
  }
  return (
    <div className={clsx('relative shrink-0 overflow-hidden border border-white/10 bg-black/40', rounded, className)} style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} width={size} height={size} className="h-full w-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-violet-400/15 bg-violet-500/[0.03] px-6 py-12 text-center">
      <div className="mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-violet-500/10 text-violet-300">{icon ?? <Disc3 size={26} />}</div>
      <h3 className="text-sm font-semibold text-white">{title}</h3>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--color-muted)]">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ title = 'Something went wrong', description, retry }: { title?: string; description: string; retry?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-rose-400/20 bg-rose-500/[0.05] px-6 py-12 text-center">
      <div className="mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-rose-500/12 text-rose-300">
        <AlertTriangle size={26} />
      </div>
      <h3 className="text-sm font-semibold text-white">{title}</h3>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--color-muted)]">{description}</p>
      {retry ? <div className="mt-4">{retry}</div> : null}
    </div>
  );
}

export function SuccessNote({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
      <Check size={14} />
      {children}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('skeleton', className)} />;
}

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={clsx('spin', className)} />;
}

export function EqualizerBars({ paused, bars = 10 }: { paused?: boolean; bars?: number }) {
  return (
    <div className={clsx('equalizer-bars', paused && 'paused')} aria-hidden>
      {Array.from({ length: bars }).map((_, i) => (
        <span key={i} style={{ animationDelay: `${(i % 5) * 0.09}s` }} />
      ))}
    </div>
  );
}

export function Progress({ value, max = 100, className }: { value: number; max?: number; className?: string }) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div className={clsx('h-1 w-full overflow-hidden rounded-full bg-white/8', className)} role="progressbar" aria-valuenow={Math.round(ratio * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-300 transition-[width] duration-500" style={{ width: `${ratio * 100}%` }} />
    </div>
  );
}

export function LinkCard({ href, title, description, icon }: { href: string; title: string; description: string; icon: ReactNode }) {
  return (
    <Link href={href} className="glass-soft card-hover group flex items-start gap-3 p-4">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-500/12 text-violet-300 transition group-hover:bg-violet-500/20">{icon}</div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-white">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-[var(--color-muted)]">{description}</p>
      </div>
    </Link>
  );
}

export function BrandMark({ size = 40 }: { size?: number }) {
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <Image src="/artwork/melo-mark.svg" alt="MELO" width={size} height={size} priority className="h-full w-full drop-shadow-[0_0_18px_rgba(139,92,246,0.55)]" />
    </div>
  );
}

export function SparkleHint({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-violet-400/15 bg-violet-500/[0.06] px-3 py-2.5 text-[11px] leading-relaxed text-violet-200/85">
      <Sparkles size={14} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </div>
  );
}
