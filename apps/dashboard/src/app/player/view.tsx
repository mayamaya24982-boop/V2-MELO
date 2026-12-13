'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  AudioLines, ChevronDown, Disc3, Heart, ListMusic, Maximize2, MicVocal, Music2, Pause, Play, Plus, Radio,
  Repeat, Repeat1, Shuffle, SkipBack, SkipForward, SlidersHorizontal, Sparkles, Square, Volume2, WifiOff, Crown, Users
} from 'lucide-react';
import type { NormalizedTrack } from '@melo/shared';
import clsx from 'clsx';
import { AppFrame, usePlayerContext } from '@/components/app-frame';
import { Artwork, Badge, EqualizerBars, EmptyState, Skeleton } from '@/components/ui';
import { GuildSwitcher, toast } from '@/components/shell';
import { SeekBar, TransportControls, VolumeControl } from '@/components/player-bar';
import { formatDuration, formatDurationShort, timeAgo } from '@/lib/format';

export function PlayerView() {
  return (
    <AppFrame>
      <PlayerBody />
    </AppFrame>
  );
}

function PlayerBody() {
  const player = usePlayerContext();
  const snapshot = player.snapshot;
  const [panel, setPanel] = useState<'queue' | 'lyrics' | 'details'>('queue');
  const [lyricsState, setLyricsState] = useState<{ loading: boolean; error: string | null; track: NormalizedTrack | null }>({ loading: false, error: null, track: null });

  const currentTrack = snapshot?.current ?? null;
  const upNext = useMemo(() => snapshot?.queue.slice(0, 8) ?? [], [snapshot?.queue]);

  // prefetch lyric availability for the current track (used by the lyric tab)
  useEffect(() => {
    if (!currentTrack || panel !== 'lyrics') return;
    setLyricsState({ loading: true, error: null, track: currentTrack });
    const timer = window.setTimeout(() => {
      setLyricsState({ loading: false, error: 'Open the lyrics page to read synced lines — this tab shows availability only.', track: currentTrack });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [currentTrack, panel]);

  if (player.guildsLoading) return <PlayerSkeleton />;
  if (!player.guilds.length) {
    return (
      <EmptyState
        icon={<Radio size={26} />}
        title="No servers yet"
        description="MELO has to be in one of your Discord servers before the player can control audio. Invite it, then join a voice channel."
        action={
          <Link href="/servers" className="btn btn-primary text-xs">
            See how to add MELO
          </Link>
        }
      />
    );
  }

  return (
    <div className="animate-fade-up">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Music player</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">{snapshot?.guildName ?? 'Select a server'}</h1>
        </div>
        <div className="flex items-center gap-2">
          <GuildSwitcher guilds={player.guilds} activeId={player.activeGuildId} onChange={player.setActiveGuild} />
          <Link href="/search" className="btn btn-ghost !py-1.5 text-xs">
            <Plus size={13} /> Add music
          </Link>
        </div>
      </header>

      {!player.bridgeOnline ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-500/[0.07] px-3 py-2.5 text-xs text-amber-200">
          <WifiOff size={14} className="mt-0.5 shrink-0" />
          The bot bridge is offline — controls are disabled until the bot worker reconnects.
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
        {/* Hero / artwork */}
        <section className="glass relative overflow-hidden p-5">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(500px_400px_at_20%_0%,rgba(139,92,246,0.22),transparent_70%)]" />
          <div className="relative flex flex-col items-center gap-5 sm:flex-row sm:items-start">
            <div className="relative w-full max-w-[300px]">
              <Artwork
                src={currentTrack?.info.artworkUrl}
                alt={currentTrack?.info.title ?? 'No track'}
                size={300}
                rounded="rounded-3xl"
                className="!h-auto !w-full aspect-square shadow-[0_40px_100px_-40px_rgba(139,92,246,0.7)]"
              />
              {currentTrack ? (
                <div className="absolute inset-x-3 bottom-3 rounded-xl bg-black/40 p-2 backdrop-blur-md">
                  <EqualizerBars paused={!snapshot || snapshot.paused} bars={18} />
                </div>
              ) : null}
            </div>
            <div className="min-w-0 flex-1 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
                <Badge tone={snapshot?.status === 'playing' ? 'green' : snapshot?.status === 'paused' ? 'yellow' : 'neutral'}>
                  {snapshot?.status ?? 'idle'}
                </Badge>
                {snapshot?.current?.info.isStream ? <Badge tone="red">LIVE</Badge> : null}
                {snapshot?.djMode ? <Badge tone="violet">DJ</Badge> : null}
              </div>
              <h2 className="mt-3 text-pretty text-2xl font-bold leading-tight text-white">
                {currentTrack?.info.title ?? (snapshot ? 'Between tracks' : 'No active session')}
              </h2>
              <p className="mt-1 text-sm text-[var(--color-muted)]">{currentTrack?.info.author ?? 'Start a track from search or your library'}</p>
              {currentTrack ? (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-[11px] text-[var(--color-muted)] sm:justify-start">
                  <span className="inline-flex items-center gap-1">
                    <Users size={11} /> {snapshot?.listenerCount ?? 0} listeners
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Crown size={11} className="text-amber-300" /> {currentTrack.requester?.username ?? 'AutoPlay'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Radio size={11} /> {currentTrack.info.sourceName ?? 'source'}
                  </span>
                </div>
              ) : null}
              {currentTrack?.info.uri ? (
                <a href={currentTrack.info.uri} target="_blank" rel="noreferrer noopener" className="mt-3 inline-flex text-[11px] text-violet-300 hover:text-violet-200">
                  Open original ↗
                </a>
              ) : null}
            </div>
          </div>

          <div className="relative mt-6">
            <SeekBar snapshot={snapshot} positionMs={player.positionMs} send={player.send} />
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <TransportControls snapshot={snapshot} positionMs={player.positionMs} send={player.send} size="lg" />
              <div className="flex items-center gap-2">
                <VolumeControl volume={snapshot?.volume ?? 0} send={player.send} />
                <button
                  type="button"
                  className={clsx('icon-btn', snapshot?.repeat !== 'off' && 'text-violet-300')}
                  onClick={() => void player.send('repeat', { mode: snapshot?.repeat === 'off' ? 'queue' : snapshot?.repeat === 'queue' ? 'track' : 'off' })}
                  aria-label="Toggle repeat"
                  title={`Repeat: ${snapshot?.repeat ?? 'off'}`}
                >
                  {snapshot?.repeat === 'track' ? <Repeat1 size={16} /> : <Repeat size={16} />}
                </button>
                <button type="button" className="icon-btn" onClick={() => void player.send('shuffle')} aria-label="Shuffle">
                  <Shuffle size={16} />
                </button>
              </div>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: 'Equalizer', href: '/equalizer', icon: <SlidersHorizontal size={14} /> },
              { label: 'Studio', href: '/studio', icon: <AudioLines size={14} /> },
              { label: 'Lyrics', href: '/lyrics', icon: <MicVocal size={14} /> },
              { label: 'Queue', href: '/queue', icon: <ListMusic size={14} /> }
            ].map((link) => (
              <Link key={link.href} href={link.href} className="glass-soft card-hover flex items-center gap-2 px-3 py-2 text-[12px] text-zinc-200">
                <span className="text-violet-300">{link.icon}</span> {link.label}
              </Link>
            ))}
          </div>
        </section>

        {/* Right column: tabs */}
        <section className="glass flex min-h-[420px] flex-col p-5">
          <div className="mb-3 flex items-center gap-1 rounded-xl border border-white/6 bg-black/25 p-1">
            {(['queue', 'lyrics', 'details'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setPanel(tab)}
                className={clsx(
                  'flex-1 rounded-lg px-3 py-1.5 text-[12px] font-medium capitalize transition',
                  panel === tab ? 'bg-violet-500/20 text-white' : 'text-[var(--color-muted)] hover:text-white'
                )}
              >
                {tab === 'queue' ? `Queue · ${snapshot?.queue.length ?? 0}` : tab}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {panel === 'queue' ? (
              upNext.length === 0 ? (
                <EmptyState icon={<ListMusic size={22} />} title="Queue is empty" description="Add tracks from search, a playlist or enable autoplay." action={<Link href="/search" className="btn btn-ghost !text-xs">Search music</Link>} />
              ) : (
                <ul className="space-y-1">
                  {upNext.map((track, index) => (
                    <li key={`${track.key}-${index}`} className="row-hover flex items-center gap-2.5 rounded-xl px-1.5 py-1.5">
                      <span className="w-4 text-right text-[10px] tabular-nums text-[var(--color-dim)]">{index + 1}</span>
                      <Artwork src={track.info.artworkUrl} alt={track.info.title} size={36} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-medium text-white">{track.info.title}</p>
                        <p className="truncate text-[10px] text-[var(--color-muted)]">{track.info.author}</p>
                      </div>
                      <span className="text-[10px] tabular-nums text-[var(--color-dim)]">{formatDuration(track.info.durationMs)}</span>
                      <button type="button" className="icon-btn" aria-label={`Jump to ${track.info.title}`} onClick={() => void player.send('jump-track', { index })}>
                        <Play size={12} />
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : null}

            {panel === 'lyrics' ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-violet-400/15 bg-violet-500/[0.06] p-3 text-[11px] leading-relaxed text-violet-200/85">
                  <Sparkles size={13} className="mb-1" />
                  Synced lyrics stream from LRCLIB on the dedicated lyrics page. The player keeps playback state so the highlight stays in
                  time with the real position.
                </div>
                {lyricsState.loading ? <Skeleton className="h-24" /> : null}
                {lyricsState.track ? (
                  <div className="rounded-xl border border-white/8 bg-black/25 p-3">
                    <p className="text-[12px] font-medium text-white">{lyricsState.track.info.title}</p>
                    <p className="text-[11px] text-[var(--color-muted)]">{lyricsState.track.info.author}</p>
                    <Link href="/lyrics" className="btn btn-primary mt-3 !py-1.5 text-xs">
                      <MicVocal size={13} /> Open synced lyrics
                    </Link>
                  </div>
                ) : null}
              </div>
            ) : null}

            {panel === 'details' ? (
              <dl className="space-y-2 text-[12px]">
                {[
                  ['Server', snapshot?.guildName ?? '—'],
                  ['Voice channel', snapshot?.voiceChannelName ?? '—'],
                  ['Status', snapshot?.status ?? 'idle'],
                  ['Volume', `${snapshot?.volume ?? 0}%`],
                  ['Repeat', snapshot?.repeat ?? 'off'],
                  ['Autoplay', snapshot?.autoplay ? 'on' : 'off'],
                  ['DJ mode', snapshot?.djMode ? 'on' : 'off'],
                  ['Position', `${formatDuration(player.positionMs)} / ${formatDuration(snapshot?.durationMs ?? 0)}`],
                  ['Queue', `${snapshot?.queue.length ?? 0} tracks`],
                  ['Bot latency', snapshot?.botLatencyMs ? `${snapshot.botLatencyMs} ms` : '—'],
                  ['Lavalink node', snapshot?.nodeName ?? '—'],
                  ['Lavalink latency', snapshot?.lavalinkLatencyMs ? `${snapshot.lavalinkLatencyMs} ms` : '—'],
                  ['Requested by', currentTrack?.requester?.username ?? '—'],
                  ['Added', currentTrack?.addedAt ? timeAgo(currentTrack.addedAt) : '—']
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-3 border-b border-white/5 pb-1.5">
                    <dt className="text-[var(--color-dim)]">{label}</dt>
                    <dd className="truncate font-medium text-zinc-200">{value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-white/5 pt-3">
            <div className="flex items-center gap-1.5">
              <button type="button" className="icon-btn" aria-label="Previous" onClick={() => void player.send('previous')} disabled={!snapshot?.current}>
                <SkipBack size={15} />
              </button>
              <button type="button" className="icon-btn" aria-label="Next" onClick={() => void player.send('skip')} disabled={!snapshot?.current}>
                <SkipForward size={15} />
              </button>
              <button type="button" className="icon-btn" aria-label="Stop" onClick={() => void player.send('stop')} disabled={!snapshot?.current}>
                <Square size={13} />
              </button>
            </div>
            <span className="text-[10px] text-[var(--color-dim)]">
              {player.connected ? 'realtime connected' : 'realtime offline'}
            </span>
          </div>
        </section>
      </div>

      {/* Queue preview strip */}
      {snapshot && snapshot.queue.length > 8 ? (
        <p className="mt-4 text-center text-[11px] text-[var(--color-dim)]">
          +{snapshot.queue.length - 8} more in queue ·{' '}
          <Link href="/queue" className="text-violet-300 hover:text-violet-200">
            manage queue
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function PlayerSkeleton() {
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Skeleton className="h-[520px]" />
      <Skeleton className="h-[520px]" />
    </div>
  );
}
