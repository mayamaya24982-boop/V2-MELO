'use client';

import Link from 'next/link';
import clsx from 'clsx';
import { Crown, Heart, ListMusic, MicVocal, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Square, Volume2, WifiOff } from 'lucide-react';
import { useCallback, useState } from 'react';
import type { PlayerSnapshot } from '@melo/shared';
import { formatDuration } from '@/lib/format';
import { Artwork, EqualizerBars, LinkCard } from './ui';

/**
 * Persistent player bar (bottom) + right rail player card.
 * Every control issues a real //api/player command.
 */

export interface PlayerControls {
  send: (action: string, params?: Record<string, unknown>) => Promise<{ ok: boolean; message: string }>;
  positionMs: number;
}

export function TransportControls({ snapshot, positionMs, send, compact, size = 'md' }: PlayerControls & { snapshot: PlayerSnapshot | null; compact?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async (action: string, params?: Record<string, unknown>) => {
      setBusy(action);
      try {
        await send(action, params);
      } finally {
        setBusy(null);
      }
    },
    [send]
  );
  const disabled = !snapshot?.current;
  const paused = snapshot?.paused ?? false;
  const iconSize = size === 'lg' ? 22 : size === 'sm' ? 15 : 18;
  const button = size === 'lg' ? 'h-12 w-12' : size === 'sm' ? 'h-7 w-7' : 'h-9 w-9';
  const repeatIcon = snapshot?.repeat === 'track' ? <Repeat1 size={iconSize - 2} /> : <Repeat size={iconSize - 2} />;

  return (
    <div className={clsx('flex items-center', compact ? 'gap-1' : 'gap-2 sm:gap-3')}>
      {!compact && (
        <button type="button" className={clsx('icon-btn', button, 'hidden sm:grid')} onClick={() => run('shuffle')} disabled={disabled} aria-label="Shuffle queue">
          <Shuffle size={iconSize - 2} />
        </button>
      )}
      <button type="button" className={clsx('icon-btn', button)} onClick={() => run('previous')} disabled={disabled || busy === 'previous'} aria-label="Previous track">
        <SkipBack size={iconSize} fill="currentColor" />
      </button>
      <button
        type="button"
        onClick={() => run(paused ? 'resume' : 'pause')}
        disabled={disabled || busy === 'pause'}
        aria-label={paused ? 'Resume' : 'Pause'}
        className={clsx(
          'grid place-items-center rounded-full bg-gradient-to-br from-violet-400 to-violet-600 text-[#0b0b12] shadow-[0_10px_40px_-10px_rgba(139,92,246,0.95)] transition hover:brightness-110 disabled:opacity-40',
          size === 'lg' ? 'h-16 w-16' : size === 'sm' ? 'h-9 w-9' : 'h-11 w-11'
        )}
      >
        {paused || !snapshot ? <Play size={iconSize + 2} fill="currentColor" /> : <Pause size={iconSize + 2} fill="currentColor" />}
      </button>
      <button type="button" className={clsx('icon-btn', button)} onClick={() => run('skip')} disabled={disabled || busy === 'skip'} aria-label="Skip track">
        <SkipForward size={iconSize} fill="currentColor" />
      </button>
      {!compact && (
        <>
          <button
            type="button"
            className={clsx('icon-btn', button, snapshot?.repeat !== 'off' && 'text-violet-300')}
            onClick={() => run('repeat', { mode: snapshot?.repeat === 'off' ? 'queue' : snapshot?.repeat === 'queue' ? 'track' : 'off' })}
            disabled={disabled}
            aria-label={`Loop: ${snapshot?.repeat ?? 'off'}`}
          >
            {repeatIcon}
          </button>
          <button type="button" className={clsx('icon-btn', button, 'hidden sm:grid')} onClick={() => run('stop')} disabled={disabled} aria-label="Stop">
            <Square size={iconSize - 4} />
          </button>
        </>
      )}
      <span className="sr-only">Playback position {formatDuration(positionMs)}</span>
    </div>
  );
}

export function SeekBar({ snapshot, positionMs, send, className }: { snapshot: PlayerSnapshot | null; positionMs: number; send: PlayerControls['send']; className?: string }) {
  const duration = snapshot?.durationMs ?? 0;
  const ratio = duration > 0 ? Math.min(1, positionMs / duration) : 0;
  const [dragging, setDragging] = useState<number | null>(null);
  const display = dragging ?? ratio;
  return (
    <div className={clsx('flex w-full items-center gap-2.5 text-[11px] tabular-nums text-[var(--color-muted)]', className)}>
      <span className="w-10 text-right">{formatDuration(positionMs)}</span>
      <input
        type="range"
        min={0}
        max={duration || 100}
        value={Math.round(display * (duration || 100))}
        step={1000}
        className="melo-range flex-1"
        style={{ ['--fill' as string]: `${display * 100}%` }}
        onChange={(e) => setDragging(Number(e.target.value) / (duration || 100))}
        onPointerUp={() => {
          if (dragging !== null && duration > 0) void send('seek', { positionMs: Math.round(dragging * duration) });
          setDragging(null);
        }}
        onKeyUp={() => {
          if (dragging !== null && duration > 0) void send('seek', { positionMs: Math.round(dragging * duration) });
          setDragging(null);
        }}
        disabled={!snapshot?.current}
        aria-label="Seek"
      />
      <span className="w-10">{snapshot?.current?.info.isStream ? 'LIVE' : formatDuration(duration)}</span>
    </div>
  );
}

export function VolumeControl({ volume, send, compact }: { volume: number; send: PlayerControls['send']; compact?: boolean }) {
  const [value, setValue] = useState(volume);
  const [editing, setEditing] = useState(false);
  const shown = editing ? value : volume;
  return (
    <div className={clsx('flex items-center gap-2', compact && 'gap-1.5')}>
      <button type="button" className="icon-btn" onClick={() => void send('volume', { volume: volume > 0 ? 0 : 80 })} aria-label={volume > 0 ? 'Mute' : 'Unmute'}>
        <Volume2 size={16} className={value === 0 ? 'opacity-40' : undefined} />
      </button>
      <input
        type="range"
        min={0}
        max={200}
        value={shown}
        onChange={(e) => {
          setEditing(true);
          setValue(Number(e.target.value));
        }}
        onPointerUp={() => {
          setEditing(false);
          void send('volume', { volume: value });
        }}
        onKeyUp={() => {
          setEditing(false);
          void send('volume', { volume: value });
        }}
        className={clsx('melo-range', compact ? 'w-16 sm:w-20' : 'w-24')}
        style={{ ['--fill' as string]: `${Math.min(100, shown / 2)}%` }}
        aria-label="Volume"
      />
      {!compact && <span className="w-9 text-[11px] tabular-nums text-[var(--color-muted)]">{volume}%</span>}
    </div>
  );
}

/** Fixed bottom player bar — shown on every authenticated page. */
export function PlayerBar({ snapshot, positionMs, send, online }: PlayerControls & { snapshot: PlayerSnapshot | null; online: boolean }) {
  const track = snapshot?.current;
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-violet-400/12 bg-[#0b0b13]/92 px-3 py-2.5 backdrop-blur-xl sm:px-5">
      <div className="mx-auto flex max-w-[1600px] items-center gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="relative">
            <Artwork src={track?.info.artworkUrl} alt={track?.info.title ?? 'No track'} size={44} rounded="rounded-xl" />
            {track ? <span className="absolute -bottom-1 -right-1 grid h-4 w-4 place-items-center rounded-full brand-gradient text-[8px] font-bold text-[#0b0b12]">M</span> : null}
          </div>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-white">
              {track ? track.info.title : online ? 'Nothing playing' : 'Music service offline'}
              {track?.requester ? <Crown size={11} className="ml-1 inline text-amber-300" aria-label="requested" /> : null}
            </p>
            <p className="truncate text-[11px] text-[var(--color-muted)]">
              {track ? `${track.info.author}${snapshot?.durationMs ? ` · ${formatDuration(snapshot.durationMs)}` : ''}` : online ? 'Search a song to begin' : <span className="inline-flex items-center gap-1"><WifiOff size={10} /> bridge disconnected</span>}
            </p>
          </div>
        </div>

        <div className="hidden flex-1 flex-col items-center gap-1 md:flex">
          <TransportControls snapshot={snapshot} positionMs={positionMs} send={send} compact />
          <SeekBar snapshot={snapshot} positionMs={positionMs} send={send} className="max-w-xl" />
        </div>

        <div className="hidden items-center gap-1.5 lg:flex">
          <Link href="/lyrics" className="btn btn-ghost !px-3 !py-1.5 text-[12px]" title="Lyrics">
            <MicVocal size={14} /> Lyrics
          </Link>
          <Link href="/queue" className="btn btn-ghost !px-3 !py-1.5 text-[12px]" title="Queue">
            <ListMusic size={14} /> {snapshot?.queue.length ?? 0}
          </Link>
          <Link href="/premium" className="btn !px-3 !py-1.5 text-[12px] !text-amber-200" style={{ background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.22)' }}>
            <Crown size={14} /> MELO
          </Link>
        </div>

        <div className="hidden items-center gap-2 xl:flex">
          <VolumeControl volume={snapshot?.volume ?? 0} send={send} compact />
          <div className="ml-1 flex items-center gap-1.5">
            <EqualizerBars paused={!snapshot || snapshot.paused} bars={8} />
            <span className="w-14 text-[10px] uppercase tracking-widest text-[var(--color-dim)]">{snapshot?.paused ? 'paused' : track ? 'live' : 'idle'}</span>
          </div>
        </div>

        <div className="ml-auto flex items-center gap-1 md:hidden">
          <TransportControls snapshot={snapshot} positionMs={positionMs} send={send} compact size="sm" />
        </div>
      </div>
    </div>
  );
}

/** Right-hand now-playing panel used by dashboard pages. */
export function NowPlayingCard({ snapshot, positionMs, send, className }: PlayerControls & { snapshot: PlayerSnapshot | null; className?: string }) {
  const track = snapshot?.current;
  return (
    <div className={clsx('glass relative overflow-hidden p-5', className)}>
      <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-violet-600/20 blur-3xl" />
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-white">
          <MicVocal size={16} className="text-violet-300" /> Now Playing
        </h2>
        {snapshot?.current ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> {snapshot.paused ? 'Paused' : 'Live'}
          </span>
        ) : null}
      </div>

      {track ? (
        <>
          <div className="relative mt-4 overflow-hidden rounded-2xl border border-violet-400/20 shadow-[0_30px_80px_-30px_rgba(139,92,246,0.6)]">
            <Artwork src={track.info.artworkUrl} alt={track.info.title} size={400} rounded="rounded-none" className="!h-auto !w-full aspect-square" />
            <div className="absolute inset-x-2 bottom-2 h-10 overflow-hidden rounded-xl bg-black/35 p-1.5 backdrop-blur">
              <EqualizerBars paused={!snapshot || snapshot.paused} bars={22} />
            </div>
          </div>
          <h3 className="mt-4 truncate text-xl font-bold text-white">{track.info.title}</h3>
          <p className="truncate text-sm text-[var(--color-muted)]">{track.info.author}</p>
          <div className="mt-3 space-y-1.5 text-[11px] text-[var(--color-muted)]">
            {track.info.albumName ? (
              <p className="flex items-center gap-2">
                <span className="text-[var(--color-dim)]">Album</span> {track.info.albumName}
              </p>
            ) : null}
            <p className="flex items-center gap-2">
              <span className="text-[var(--color-dim)]">Requested by</span>
              {track.requester?.username ?? 'AutoPlay'}
              {track.requester ? <Crown size={11} className="text-amber-300" /> : null}
            </p>
            <p className="flex items-center gap-2">
              <span className="text-[var(--color-dim)]">Source</span> {track.info.sourceName ?? 'unknown'}
            </p>
          </div>
          <div className="mt-4">
            <SeekBar snapshot={snapshot} positionMs={positionMs} send={send} />
          </div>
          <div className="mt-4 flex items-center justify-between">
            <TransportControls snapshot={snapshot} positionMs={positionMs} send={send} />
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="icon-btn"
                aria-label="Save to favourites"
                onClick={async () => {
                  await fetch('/api/favourites', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                      trackKey: track.key,
                      title: track.info.title,
                      author: track.info.author,
                      identifier: track.info.identifier,
                      uri: track.info.uri,
                      coverUrl: track.info.artworkUrl,
                      durationMs: track.info.durationMs,
                      sourceName: track.info.sourceName
                    })
                  });
                }}
              >
                <Heart size={16} />
              </button>
              <Link href="/queue" className="icon-btn" aria-label="Open queue">
                <ListMusic size={16} />
              </Link>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <VolumeControl volume={snapshot?.volume ?? 0} send={send} compact />
            <button
              type="button"
              className={clsx('rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-widest transition', snapshot?.autoplay ? 'border-violet-400/40 bg-violet-500/15 text-violet-200' : 'border-white/10 text-[var(--color-dim)]')}
              onClick={() => void send('autoplay', { enabled: !snapshot?.autoplay })}
            >
              Autoplay {snapshot?.autoplay ? 'on' : 'off'}
            </button>
          </div>
        </>
      ) : (
        <div className="mt-6 flex flex-col items-center py-8 text-center">
          <div className="mb-3 relative grid h-20 w-20 place-items-center rounded-full bg-violet-500/10">
            <div className="absolute inset-0 animate-pulse-glow rounded-full border border-violet-400/20" />
            <Play size={26} className="text-violet-300" />
          </div>
          <p className="text-sm font-medium text-white">Nothing is playing</p>
          <p className="mt-1 max-w-[220px] text-xs text-[var(--color-muted)]">Use the search above or start a playlist to begin a session.</p>
          <Link href="/playlists" className="btn btn-ghost mt-4 !text-xs">
            Open library
          </Link>
        </div>
      )}
    </div>
  );
}

/** Sidebar quick links shared by the dashboard home. */
export function DashboardQuickLinks() {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <LinkCard href="/equalizer" title="Equalizer" description="15 real bands with anti-clip safety." icon={<Shuffle size={16} />} />
      <LinkCard href="/studio" title="Audio Studio" description="Effects rack: nightcore, karaoke, 8D…" icon={<Heart size={16} />} />
    </div>
  );
}
