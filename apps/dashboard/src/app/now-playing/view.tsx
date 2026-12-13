'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Activity, Bookmark, Check, Crown, Heart, Headphones, Info, ListMusic, Loader2, MicVocal, Music2, Pause, Play,
  Radio, Share2, SlidersHorizontal, StickyNote, Users, Wifi, WifiOff
} from 'lucide-react';
import clsx from 'clsx';
import { AppFrame, usePlayerContext } from '@/components/app-frame';
import { Artwork, Badge, EmptyState, EqualizerBars, Skeleton } from '@/components/ui';
import { GuildSwitcher, toast } from '@/components/shell';
import { SeekBar, TransportControls, VolumeControl } from '@/components/player-bar';
import { formatDuration, timeAgo } from '@/lib/format';

/**
 * Dedicated Now Playing screen — a lean, TV/tablet-friendly view.
 *
 * Layout differs from /player on purpose: this is a passive status display with
 * minimal chrome, designed to be left open on a screen in a server. It still
 * carries real controls (they call the same bridge actions).
 */
export function NowPlayingView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

function Body() {
  const player = usePlayerContext();
  const snapshot = player.snapshot;
  const track = snapshot?.current ?? null;
  const [saving, setSaving] = useState(false);
  const [bookmarking, setBookmarking] = useState(false);
  const [clock, setClock] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  if (player.guildsLoading) {
    return <div className="grid gap-4 xl:grid-cols-[1.3fr_1fr]"><Skeleton className="h-[500px]" /><Skeleton className="h-[500px]" /></div>;
  }

  return (
    <div className="animate-fade-up">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={clsx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium', player.connected ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300' : 'border-amber-400/25 bg-amber-500/10 text-amber-300')}>
            {player.connected ? <Wifi size={11} /> : <WifiOff size={11} />} {player.connected ? 'realtime' : 'reconnecting'}
          </span>
          {snapshot ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--color-muted)]">
              <Radio size={11} className={snapshot.paused ? 'text-amber-300' : 'animate-pulse text-emerald-400'} />
              {snapshot.guildName} · {snapshot.voiceChannelName ?? 'voice'}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden text-[10px] text-[var(--color-dim)] sm:block">{new Date(clock).toLocaleTimeString()}</span>
          <GuildSwitcher guilds={player.guilds} activeId={player.activeGuildId} onChange={player.setActiveGuild} />
        </div>
      </header>

      {!track ? (
        <EmptyState
          icon={<Music2 size={26} />}
          title="Nothing playing"
          description="This screen mirrors the live session. Start a track from any other page or from Discord and it appears here instantly."
          action={<Link href="/search" className="btn btn-primary !text-xs">Find something to play</Link>}
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1.35fr_1fr]">
          {/* Immersive artwork panel */}
          <section className="relative overflow-hidden rounded-3xl border border-violet-400/15">
            <div className="absolute inset-0">
              <Artwork src={track.info.artworkUrl} alt="" size={1200} rounded="rounded-none" className="!h-full !w-full opacity-25 blur-2xl" />
            </div>
            <div className="relative flex flex-col gap-5 bg-gradient-to-br from-[#0c0b15]/85 via-[#0a0a11]/90 to-[#0a0a11]/95 p-5 sm:flex-row sm:items-start">
              <Artwork
                src={track.info.artworkUrl}
                alt={track.info.title}
                size={260}
                rounded="rounded-2xl"
                className="!h-auto w-full max-w-[260px] shrink-0 aspect-square shadow-[0_40px_90px_-40px_rgba(139,92,246,0.85)]"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={snapshot?.paused ? 'yellow' : 'green'}>{snapshot?.paused ? 'paused' : 'playing'}</Badge>
                  {track.info.isStream ? <Badge tone="red">LIVE</Badge> : null}
                  {snapshot?.djMode ? <Badge tone="violet">DJ mode</Badge> : null}
                  {snapshot?.autoplay ? <Badge tone="blue">autoplay</Badge> : null}
                </div>
                <h1 className="mt-2 text-pretty text-2xl font-bold leading-tight text-white sm:text-3xl">{track.info.title}</h1>
                <p className="mt-1 text-sm text-[var(--color-muted)]">{track.info.author}</p>
                {track.info.albumName ? <p className="mt-0.5 text-[11px] text-[var(--color-dim)]">{track.info.albumName}</p> : null}

                <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-[var(--color-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <Crown size={11} className="text-amber-300" /> {track.requester?.username ?? 'AutoPlay'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Users size={11} /> {snapshot?.listenerCount ?? 0} listening
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Headphones size={11} /> vol {snapshot?.volume ?? 0}%
                  </span>
                  {track.addedAt ? <span className="text-[10px] text-[var(--color-dim)]">queued {timeAgo(track.addedAt)}</span> : null}
                </div>

                <div className="mt-4 flex items-center gap-2">
                  <TransportControls snapshot={snapshot} positionMs={player.positionMs} send={player.send} />
                </div>
                <div className="mt-2 max-w-md">
                  <SeekBar snapshot={snapshot} positionMs={player.positionMs} send={player.send} />
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <VolumeControl volume={snapshot?.volume ?? 0} send={player.send} compact />
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Favourite"
                      disabled={saving}
                      onClick={async () => {
                        setSaving(true);
                        try {
                          const response = await fetch('/api/favourites', {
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
                          toast(response.ok ? 'Saved to favourites' : 'Could not save', response.ok ? 'success' : 'error');
                        } finally {
                          setSaving(false);
                        }
                      }}
                    >
                      {saving ? <Loader2 size={15} className="spin" /> : <Heart size={15} />}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Bookmark this moment"
                      disabled={bookmarking}
                      onClick={async () => {
                        setBookmarking(true);
                        try {
                          const response = await fetch('/api/bookmarks', {
                            method: 'POST',
                            headers: { 'content-type': 'application/json' },
                            body: JSON.stringify({
                              title: track.info.title,
                              author: track.info.author,
                              identifier: track.info.identifier,
                              uri: track.info.uri,
                              positionMs: Math.round(player.positionMs)
                            })
                          });
                          toast(response.ok ? `Bookmarked at ${formatDuration(player.positionMs)}` : 'Could not bookmark', response.ok ? 'success' : 'error');
                        } finally {
                          setBookmarking(false);
                        }
                      }}
                    >
                      {bookmarking ? <Loader2 size={15} className="spin" /> : <Bookmark size={15} />}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Copy song link"
                      onClick={async () => {
                        const url = track.info.uri ?? `${window.location.origin}/now-playing`;
                        await navigator.clipboard.writeText(url).catch(() => undefined);
                        toast('Link copied', 'success');
                      }}
                    >
                      <Share2 size={15} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <div className="space-y-4">
            <section className="glass p-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
                  <Activity size={14} className="text-violet-300" /> Stream status
                </h2>
                <EqualizerBars paused={snapshot?.paused} bars={12} />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-[10.5px]">
                {[
                  ['Position', formatDuration(player.positionMs)],
                  ['Duration', track.info.isStream ? 'live stream' : formatDuration(snapshot?.durationMs ?? 0)],
                  ['Repeat', snapshot?.repeat ?? 'off'],
                  ['Node', snapshot?.nodeName ?? '—'],
                  ['Bot latency', snapshot?.botLatencyMs !== null && snapshot?.botLatencyMs !== undefined ? `${snapshot.botLatencyMs} ms` : '—'],
                  ['Node latency', snapshot?.lavalinkLatencyMs !== null && snapshot?.lavalinkLatencyMs !== undefined ? `${snapshot.lavalinkLatencyMs} ms` : '—']
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-white/6 bg-black/20 px-2.5 py-1.5">
                    <p className="text-[9px] uppercase tracking-wider text-[var(--color-dim)]">{label}</p>
                    <p className="font-mono text-[11px] text-zinc-200">{value}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex gap-1.5">
                <Link href="/queue" className="btn btn-ghost flex-1 !py-1.5 text-[11px]">
                  <ListMusic size={12} /> Queue · {snapshot?.queue.length ?? 0}
                </Link>
                <Link href="/lyrics" className="btn btn-ghost flex-1 !py-1.5 text-[11px]">
                  <MicVocal size={12} /> Lyrics
                </Link>
                <Link href="/equalizer" className="btn btn-ghost flex-1 !py-1.5 text-[11px]">
                  <SlidersHorizontal size={12} /> EQ
                </Link>
              </div>
            </section>

            <section className="glass p-4">
              <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
                <ListMusic size={14} className="text-violet-300" /> Coming up
              </h2>
              {!snapshot?.queue.length ? (
                <p className="mt-2 text-[11px] text-[var(--color-dim)]">Queue is empty{snapshot?.autoplay ? ' — autoplay will add a recommendation when this track ends.' : '.'}</p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {snapshot.queue.slice(0, 5).map((next, index) => (
                    <li key={`${next.key}-${index}`} className="flex items-center gap-2">
                      <span className="w-3 text-[9px] tabular-nums text-[var(--color-dim)]">{index + 1}</span>
                      <Artwork src={next.info.artworkUrl} alt={next.info.title} size={28} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11px] text-white">{next.info.title}</p>
                        <p className="truncate text-[9px] text-[var(--color-dim)]">{next.info.author}</p>
                      </div>
                      <span className="text-[9px] tabular-nums text-[var(--color-dim)]">{formatDuration(next.info.durationMs)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="glass-soft flex items-start gap-2 p-3 text-[10.5px] leading-relaxed text-[var(--color-muted)]">
              <Info size={13} className="mt-0.5 shrink-0 text-violet-300" />
              <span>
                This screen reads the same snapshot stream as every other page — one WebSocket per browser tab, no polling. Keep it open on
                a TV and it updates within a second of the bot changing state.
              </span>
            </section>

            {track.info.extras && Object.keys(track.info.extras).length > 0 ? (
              <section className="glass p-4">
                <h2 className="text-[12px] font-semibold text-white">Provider metadata</h2>
                <dl className="mt-1.5 space-y-1 text-[10px]">
                  {Object.entries(track.info.extras).slice(0, 6).map(([key, value]) => (
                    <div key={key} className="flex justify-between gap-3 border-b border-white/5 pb-1">
                      <dt className="text-[var(--color-dim)]">{key}</dt>
                      <dd className="truncate text-zinc-300">{String(value)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}
          </div>
        </div>
      )}

      {snapshot && !track ? (
        <div className="mt-4 flex items-center gap-2 text-[11px] text-[var(--color-muted)]">
          <Pause size={12} /> Session is connected but between tracks.
          <button type="button" className="text-violet-300" onClick={() => void player.send('resume')}>
            <Play size={11} className="inline" /> try resuming
          </button>
        </div>
      ) : null}
      {snapshot?.paused ? (
        <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-500/10 px-2.5 py-1 text-[10px] text-amber-200">
          <Check size={10} /> Paused — the progress bar is frozen at the real position
        </div>
      ) : null}
    </div>
  );
}
