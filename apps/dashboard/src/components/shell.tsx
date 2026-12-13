'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import {
  Activity, AudioLines, AudioWaveform, BarChart3, Bookmark, Compass, Crown, Disc3, Gauge, Headphones, Heart, History,
  Home, Info, LayoutDashboard, Library, ListMusic, Mic2, Music2, Play, Radio, Search, Server, Settings,
  Shield, SlidersHorizontal, Sparkles, Users, Zap, ChevronLeft, Menu, X, ChevronDown
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { BrandMark } from './ui';
import { useSession } from '@/lib/hooks';

/** Application shell: sidebar + content + mobile nav + toasts. */

export interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
  hint?: string;
}

const ICON = 17;

export const primaryNav: NavItem[] = [
  { href: '/dashboard', label: 'Home', icon: <Home size={ICON} /> },
  { href: '/player', label: 'Music Player', icon: <Disc3 size={ICON} /> },
  { href: '/queue', label: 'Queue', icon: <ListMusic size={ICON} /> },
  { href: '/playlists', label: 'Playlists', icon: <Library size={ICON} /> },
  { href: '/equalizer', label: 'Equalizer', icon: <SlidersHorizontal size={ICON} /> },
  { href: '/studio', label: 'Audio Studio', icon: <AudioWaveform size={ICON} /> },
  { href: '/lyrics', label: 'Lyrics', icon: <Mic2 size={ICON} /> },
  { href: '/discovery', label: 'Discovery', icon: <Compass size={ICON} /> },
  { href: '/history', label: 'History', icon: <History size={ICON} /> },
  { href: '/stats', label: 'Statistics', icon: <BarChart3 size={ICON} /> },
  { href: '/profile', label: 'Profile', icon: <Users size={ICON} /> }
];

export const secondaryNav: NavItem[] = [
  { href: '/servers', label: 'Servers', icon: <Server size={ICON} /> },
  { href: '/settings', label: 'Bot Settings', icon: <Settings size={ICON} /> },
  { href: '/premium', label: 'Premium', icon: <Crown size={ICON} /> },
  { href: '/developer', label: 'Developer', icon: <Gauge size={ICON} /> },
  { href: '/support', label: 'Support', icon: <Info size={ICON} /> }
];

export function LogoBlock({ collapsed }: { collapsed?: boolean }) {
  return (
    <Link href="/dashboard" className="flex items-center gap-3 px-1">
      <BrandMark size={40} />
      {!collapsed && (
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[17px] font-bold tracking-tight text-white">
            MELO
            <span className="grid h-4 w-4 place-items-center rounded-full bg-violet-500 text-[9px] text-white">✓</span>
          </p>
          <p className="text-[11px] text-[var(--color-muted)]">Music Bot ♪</p>
        </div>
      )}
    </Link>
  );
}

function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <Link
      href={item.href}
      className={clsx(
        'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition',
        active ? 'bg-gradient-to-r from-violet-600/90 to-violet-500/40 text-white shadow-[0_10px_30px_-14px_rgba(139,92,246,0.9)]' : 'text-zinc-400 hover:bg-white/[0.04] hover:text-white'
      )}
      aria-current={active ? 'page' : undefined}
    >
      <span className={clsx('transition', active ? 'text-white' : 'text-zinc-500 group-hover:text-violet-300')}>{item.icon}</span>
      <span className="truncate">{item.label}</span>
      {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-white shadow-[0_0_10px_2px_rgba(255,255,255,0.6)]" />}
    </Link>
  );
}

export function Sidebar() {
  const pathname = usePathname();
  const { user: sessionUser } = useSession();
  const user = sessionUser ? { name: sessionUser.displayName, avatar: sessionUser.avatar } : null;
  const [collapsed, setCollapsed] = useState(false);
  const isActive = (href: string) => pathname === href || (href !== '/dashboard' && pathname?.startsWith(`${href}/`));

  const collapseBtn = (
    <button type="button" onClick={() => setCollapsed((v) => !v)} className="hidden lg:grid icon-btn ml-auto" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
      <ChevronLeft size={16} className={clsx('transition-transform', collapsed && 'rotate-180')} />
    </button>
  );

  return (
    <aside className={clsx('sticky top-0 hidden h-screen shrink-0 flex-col gap-4 px-4 py-5 lg:flex', collapsed ? 'w-[88px]' : 'w-[248px]')}>
      <div className="flex items-center">
        <LogoBlock collapsed={collapsed} />
        {collapseBtn}
      </div>

      <nav className="flex flex-col gap-1 overflow-y-auto pr-1" aria-label="Primary">
        {primaryNav.map((item) => (
          <NavLink key={item.href} item={item} active={!!isActive(item.href)} />
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-1 border-t border-white/5 pt-3">
        {!collapsed && <p className="px-3 pb-1 text-[10px] uppercase tracking-[0.18em] text-[var(--color-dim)]">Manage</p>}
        {secondaryNav.map((item) => (
          <NavLink key={item.href} item={item} active={!!isActive(item.href)} />
        ))}
      </div>

      {!collapsed && (
        <Link href="/profile" className="glass-soft flex items-center gap-3 p-3 transition hover:border-violet-400/30">
          <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full border border-violet-400/30 bg-violet-500/20">
            {user?.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.avatar} alt={user.name} className="h-full w-full object-cover" />
            ) : (
              <div className="grid h-full w-full place-items-center text-violet-200">
                <Headphones size={16} />
              </div>
            )}
            <span className="absolute -bottom-0 -right-0 h-2.5 w-2.5 rounded-full border-2 border-[#12121C] bg-emerald-400" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-semibold text-white">{user?.name ?? 'Guest listener'}</p>
            <p className="truncate text-[10px] text-[var(--color-muted)]">
              {sessionUser ? (sessionUser.isPremium ? 'Premium member' : 'Free plan') : 'Not signed in'}
            </p>
          </div>
        </Link>
      )}
    </aside>
  );
}

export function MobileNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const items = [...primaryNav.slice(0, 8), ...secondaryNav];
  return (
    <>
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-white/5 bg-[#09090F]/85 px-4 py-3 backdrop-blur lg:hidden">
        <LogoBlock />
        <button type="button" className="icon-btn" onClick={() => setOpen((v) => !v)} aria-label="Toggle navigation" aria-expanded={open}>
          {open ? <X size={18} /> : <Menu size={18} />}
        </button>
      </header>
      {open && (
        <div className="fixed inset-0 top-[57px] z-30 overflow-y-auto bg-[#09090F]/96 px-4 py-4 backdrop-blur lg:hidden">
          <div className="grid grid-cols-2 gap-2">
            {items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={clsx(
                  'flex items-center gap-2 rounded-xl border px-3 py-3 text-[13px]',
                  pathname === item.href ? 'border-violet-400/40 bg-violet-500/15 text-white' : 'border-white/5 bg-white/[0.02] text-zinc-300'
                )}
              >
                {item.icon}
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** Small top bar used by pages that don't manage a player bar. */
export function PageHeader({ title, subtitle, actions, icon }: { title: string; subtitle?: string; actions?: ReactNode; icon?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="flex items-center gap-3">
        {icon ? <div className="grid h-11 w-11 place-items-center rounded-2xl bg-violet-500/12 text-violet-300">{icon}</div> : null}
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">{title}</h1>
          {subtitle ? <p className="mt-0.5 max-w-2xl text-sm text-[var(--color-muted)]">{subtitle}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export const navIcons = {
  Activity, AudioLines, AudioWaveform, BarChart3, Bookmark, Compass, Crown, Disc3, Gauge, Heart, Search, Play,
  Radio, Shield, Sparkles, Zap, Settings, LayoutDashboard, Music2
};


/* ── Toasts ─────────────────────────────────────────────────────────────── */

interface ToastItem {
  id: number;
  tone: 'success' | 'error' | 'info';
  message: string;
}

type ToastListener = (toast: ToastItem) => void;
const listeners = new Set<ToastListener>();
let toastId = 0;

/** Fire a toast from anywhere (client components). */
export function toast(message: string, tone: ToastItem['tone'] = 'info'): void {
  const item: ToastItem = { id: ++toastId, tone, message };
  for (const listener of listeners) listener(item);
}

export function ToastViewport() {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => {
    const listener: ToastListener = (item) => {
      setItems((prev) => [...prev.slice(-2), item]);
      window.setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== item.id)), 4200);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  if (!items.length) return null;
  return (
    <div className="pointer-events-none fixed bottom-24 right-4 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2 sm:bottom-28">
      {items.map((item) => (
        <div
          key={item.id}
          role="status"
          className={clsx(
            'animate-fade-up pointer-events-auto flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs shadow-2xl backdrop-blur-xl',
            item.tone === 'success' && 'border-emerald-400/30 bg-emerald-500/12 text-emerald-100',
            item.tone === 'error' && 'border-rose-400/30 bg-rose-500/12 text-rose-100',
            item.tone === 'info' && 'border-violet-400/30 bg-[#15121f]/95 text-violet-100'
          )}
        >
          <span className="mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-80" />
          <span className="leading-relaxed">{item.message}</span>
        </div>
      ))}
    </div>
  );
}

/** Server switcher shown in page headers. */
export function GuildSwitcher({
  guilds,
  activeId,
  onChange,
  loading
}: {
  guilds: Array<{ id: string; name: string; iconUrl: string | null; active: boolean }>;
  activeId: string | null;
  onChange: (id: string) => void;
  loading?: boolean;
}) {
  const active = guilds.find((g) => g.id === activeId);
  if (loading) return <div className="skeleton h-10 w-52 rounded-xl" />;
  if (!guilds.length) {
    return (
      <Link href="/servers" className="btn btn-ghost !text-xs">
        Add MELO to a server
      </Link>
    );
  }
  return (
    <label className="relative flex items-center gap-2 rounded-xl border border-white/8 bg-white/[0.03] pl-2 pr-3 py-1.5">
      <span className="relative h-6 w-6 shrink-0 overflow-hidden rounded-lg bg-violet-500/20">
        {active?.iconUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={active.iconUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="grid h-full w-full place-items-center text-[10px] font-bold text-violet-200">{active?.name?.[0] ?? 'M'}</span>
        )}
      </span>
      <span className="sr-only">Active server</span>
      <select
        value={activeId ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-[180px] cursor-pointer appearance-none bg-transparent pr-4 text-xs font-medium text-white outline-none"
      >
        {guilds.map((guild) => (
          <option key={guild.id} value={guild.id} className="bg-[#12121C]">
            {guild.name}
            {guild.active ? ' · playing' : ''}
          </option>
        ))}
      </select>
      <ChevronDown size={13} className="pointer-events-none absolute right-2.5 text-zinc-400" />
    </label>
  );
}
