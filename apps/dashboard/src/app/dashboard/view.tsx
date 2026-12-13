'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Activity, ArrowRight, BarChart3, Clock, Compass, Disc3, Heart, Library, ListMusic, Play, Plus, Search,
  Sparkles, Timer, TrendingUp, WifiOff, Crown, Radio
} from 'lucide-react';
import type { HistoryRecord, PlaylistRecord, StatsOverview } from '@melo/shared';
import { AppFrame, usePlayerContext } from '@/components/app-frame';
import { Artwork, Badge, EmptyState, StatTile } from '@/components/ui';
import { GuildSwitcher, toast } from '@/components/shell';
import { NowPlayingCard } from '@/components/player-bar';
import { formatDurationShort, timeAgo } from '@/lib/format';

interface DashboardProps {
  user: { displayName: string; avatar: string | null; isPremium: boolean };
  stats: StatsOverview | null;
  recent: HistoryRecord[];
  playlists: PlaylistRecord[];
  favourites: number;
  savedQueueCount: number;
  botHealth: { guilds: number; nodes: Array<{ id: string; connected: boolean; players: number; pingMs: number | null }>; online: boolean; uptimeSeconds: number; version: string } | null;
}

export function DashboardView(props: DashboardProps) {
  return (
    <AppFrame>
      <DashboardBody {...props} />
    </AppFrame>
  );
}

function DashboardBody({ user, stats, recent, playlists, favourites, savedQueueCount, botHealth }: DashboardProps) {
  const player = usePlayerContext();
  const [quickQuery, setQuickQuery] = useState('');
  const [results, setResults] = useState<Array<{ identifier: string; title: string; author: string; durationMs: number; artworkUrl: string | null; uri: string | null; sourceName: string | null }>>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [showResults, setShowResults] = useState(false);

  const hour = new Date().getHours();
  const greeting = hour < 5 ? 'Still awake' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  useEffect(() => {
    if (quickQuery.trim().length < 2) {
      setResults([]);
      setSearchError(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(quickQuery)}&guildId=${player.activeGuildId ?? ''}`, { signal: controller.signal });
        const data = (await response.json()) as { tracks?: typeof results; error?: string; offline?: boolean };
        if (!response.ok) throw new Error(data.error ?? 'Search failed');
        if (data.offline) throw new Error('The music service is offline — start the bot to search.');
        setResults(data.tracks ?? []);
        setShowResults(true);
      } catch (error) {
        if ((error as Error).name !== 'AbortError') setSearchError((error as Error).message);
      } finally {
        setSearching(false);
      }
    }, 420);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [quickQuery, player.activeGuildId]);

  const queueTrack = async (track: (typeof results)[number]) => {
    const voiceChannelId = player.snapshot?.voiceChannelId;
    if (!voiceChannelId) {
      toast('Join a voice channel in Discord and run /join so MELO can play.', 'error');
      return;
    }
    const result = await player.send('play-tracks', { tracks: [track], voiceChannelId });
    toast(result.message, result.ok ? 'success' : 'error');
  };

  const activeServer = player.guilds.find((g) => g.id === player.activeGuildId);
  const listeningThisWeek = stats?.totalListeningMs ?? 0;

  return (
    <>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">
            {greeting}, {user.displayName.split(' ')[0]}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-[28px]">
            Your space is ready{player.snapshot?.current ? ' — music is playing' : ''}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <GuildSwitcher guilds={player.guilds} activeId={player.activeGuildId} onChange={player.setActiveGuild} loading={player.guildsLoading} />
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium ${player.connected ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300' : 'border-amber-400/25 bg-amber-500/10 text-amber-300'}`}
            title={player.connected ? 'Realtime channel connected' : 'Realtime channel reconnecting'}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${player.connected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            {player.connected ? 'live' : 'reconnecting'}
          </span>
        </div>
      </header>

      {/* ── Quick search ─────────────────────────────────────────────── */}
      <div className="relative z-20 mb-5">
        <div className="glass flex items-center gap-2 p-2">
          <Search size={16} className="ml-2 text-[var(--color-dim)]" />
          <input
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
            onFocus={() => results.length && setShowResults(true)}
            placeholder="Search a song, artist or paste a link — then queue it to the active server"
            className="h-9 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-[var(--color-dim)]"
            aria-label="Search music"
          />
          {searching ? <span className="text-[11px] text-[var(--color-dim)]">searching…</span> : null}
          <Link href="/search" className="btn btn-ghost hidden !py-1.5 text-xs sm:inline-flex">
            Advanced <ArrowRight size={13} />
          </Link>
        </div>
        {showResults && (results.length > 0 || searchError) ? (
          <div className="absolute inset-x-0 top-full mt-2 overflow-hidden rounded-2xl border border-violet-400/20 bg-[#0d0d16]/97 shadow-2xl backdrop-blur-xl">
            {searchError ? (
              <p className="flex items-center gap-2 px-4 py-3 text-xs text-rose-300">
                <WifiOff size={13} /> {searchError}
              </p>
            ) : (
              <>
                {results.slice(0, 6).map((track) => (
                  <div key={`${track.sourceName}:${track.identifier}`} className="flex items-center gap-3 border-b border-white/5 px-3 py-2 last:border-0">
                    <Artwork src={track.artworkUrl} alt={track.title} size={38} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-white">{track.title}</p>
                      <p className="truncate text-[11px] text-[var(--color-muted)]">
                        {track.author} · {track.durationMs ? formatDurationShort(track.durationMs) : 'live'}
                      </p>
                    </div>
                    <button type="button" className="icon-btn" onClick={() => void queueTrack(track)} aria-label={`Queue ${track.title}`}>
                      <Plus size={15} />
                    </button>
                  </div>
                ))}
                <button type="button" className="w-full px-3 py-2 text-left text-[11px] text-violet-300 hover:bg-white/5" onClick={() => setShowResults(false)}>
                  Close results
                </button>
              </>
            )}
          </div>
        ) : null}
      </div>

      {/* ── Stats row ─────────────────────────────────────────────────── */}
      <section className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Listening · 7 days" value={formatDurationShort(listeningThisWeek)} hint={`${stats?.tracksPlayed ?? 0} plays`} icon={<Clock size={18} />} accent />
        <StatTile label="Library" value={String(playlists.length)} hint={`${favourites} favourites`} icon={<Library size={18} />} />
        <StatTile label="Saved sessions" value={String(savedQueueCount)} hint="restore any queue" icon={<Timer size={18} />} />
        <StatTile
          label="Bot"
          value={botHealth ? (botHealth.online ? 'online' : 'degraded') : 'offline'}
          hint={botHealth ? `${botHealth.guilds} servers · ${botHealth.nodes.filter((n) => n.connected).length}/${botHealth.nodes.length} nodes` : 'bridge unreachable'}
          icon={<Radio size={18} />}
        />
      </section>

      <div className="grid gap-4 xl:grid-cols-[1.65fr_1fr]">
        <div className="space-y-4">
          {/* Session card */}
          <SessionCard />

          {/* Moods */}
          <section className="glass p-5">
            <div className="mb-3 flex items-end justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-[15px] font-semibold text-white">
                  <Compass size={16} className="text-violet-300" /> Mood mixes
                </h2>
                <p className="text-xs text-[var(--color-muted)]">Start a session in one click — built from live sources.</p>
              </div>
              <Link href="/discovery" className="text-[11px] text-violet-300 hover:text-violet-200">
                Discovery →
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                { key: 'chill', label: 'Chill', img: '/artwork/mood-chill.svg' },
                { key: 'gaming', label: 'Gaming', img: '/artwork/mood-gaming.svg' },
                { key: 'focus', label: 'Focus', img: '/artwork/mood-focus.svg' },
                { key: 'night-drive', label: 'Night drive', img: '/artwork/mood-night-drive.svg' }
              ].map((mood) => (
                <Link
                  key={mood.key}
                  href={`/discovery?mood=${mood.key}`}
                  className="group relative overflow-hidden rounded-xl border border-white/8 bg-black/30 transition hover:border-violet-400/35"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={mood.img} alt="" className="aspect-[4/3] w-full object-cover opacity-85 transition group-hover:opacity-100" />
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-2.5 pb-2 pt-6 text-[12px] font-medium text-white">
                    {mood.label}
                  </span>
                </Link>
              ))}
            </div>
          </section>

          {/* Recent plays */}
          <section className="glass p-5">
            <div className="mb-3 flex items-end justify-between">
              <h2 className="flex items-center gap-2 text-[15px] font-semibold text-white">
                <TrendingUp size={16} className="text-violet-300" /> Recently played
              </h2>
              <Link href="/history" className="text-[11px] text-violet-300 hover:text-violet-200">
                Full history →
              </Link>
            </div>
            {recent.length === 0 ? (
              <EmptyState
                icon={<Disc3 size={24} />}
                title="No plays yet"
                description="Once MELO finishes a track in one of your servers it appears here with real timestamps."
                action={
                  <Link href="/playlists" className="btn btn-ghost !text-xs">
                    Open your library
                  </Link>
                }
              />
            ) : (
              <ul className="divide-y divide-white/5">
                {recent.map((entry, index) => (
                  <li key={`${entry.identifier}-${entry.playedAt}-${index}`} className="row-hover flex items-center gap-3 py-2">
                    <span className="w-4 text-right text-[11px] tabular-nums text-[var(--color-dim)]">{index + 1}</span>
                    <Artwork src={entry.coverUrl} alt={entry.title} size={38} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-white">{entry.title}</p>
                      <p className="truncate text-[11px] text-[var(--color-muted)]">{entry.author}</p>
                    </div>
                    <span className="hidden text-[11px] tabular-nums text-[var(--color-dim)] sm:block">{timeAgo(entry.playedAt)}</span>
                    <span className="hidden text-[11px] tabular-nums text-[var(--color-dim)] md:block">{formatDurationShort(entry.playedMs)}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Save to favourites"
                      onClick={async () => {
                        const response = await fetch('/api/favourites', {
                          method: 'POST',
                          headers: { 'content-type': 'application/json' },
                          body: JSON.stringify({
                            trackKey: `${entry.sourceName}:${entry.identifier}`,
                            title: entry.title,
                            author: entry.author,
                            identifier: entry.identifier,
                            uri: entry.uri,
                            coverUrl: entry.coverUrl,
                            durationMs: entry.durationMs,
                            sourceName: entry.sourceName
                          })
                        });
                        toast(response.ok ? 'Added to favourites' : 'Could not save that track', response.ok ? 'success' : 'error');
                      }}
                    >
                      <Heart size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="space-y-4">
          <NowPlayingCard snapshot={player.snapshot} positionMs={player.positionMs} send={player.send} />
          {!player.bridgeOnline ? (
            <div className="flex items-start gap-2 rounded-2xl border border-amber-400/20 bg-amber-500/[0.06] p-3 text-[11px] leading-relaxed text-amber-200/90">
              <WifiOff size={14} className="mt-0.5 shrink-0" />
              The bot bridge is unreachable. Playback controls need the bot worker running with <code className="text-amber-100">BOT_BRIDGE_SECRET</code> set.
            </div>
          ) : null}

          <section className="glass p-5">
            <div className="mb-3 flex items-end justify-between">
              <h2 className="flex items-center gap-2 text-[15px] font-semibold text-white">
                <ListMusic size={16} className="text-violet-300" /> Your library
              </h2>
              <Link href="/playlists" className="text-[11px] text-violet-300 hover:text-violet-200">
                View all →
              </Link>
            </div>
            {playlists.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-[var(--color-muted)]">
                You have no playlists yet.
                <Link href="/playlists" className="ml-1 text-violet-300">
                  Create one
                </Link>
              </div>
            ) : (
              <ul className="space-y-1.5">
                {playlists.slice(0, 4).map((playlist) => (
                  <li key={playlist.id}>
                    <Link href={`/playlists/${playlist.id}`} className="flex items-center gap-2.5 rounded-xl p-1.5 transition hover:bg-white/[0.04]">
                      <Artwork src={playlist.artworkUrl} alt={playlist.name} size={36} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-medium text-white">{playlist.name}</p>
                        <p className="text-[10px] text-[var(--color-muted)]">
                          {playlist.trackCount} tracks · {formatDurationShort(playlist.totalDurationMs)}
                        </p>
                      </div>
                      {playlist.isPublic ? <Badge tone="green">public</Badge> : <Badge tone="neutral">private</Badge>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="glass p-5">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-white">
              <Activity size={16} className="text-violet-300" /> Top artists · week
            </h2>
            {!stats || stats.topArtists.length === 0 ? (
              <p className="mt-2 text-xs leading-relaxed text-[var(--color-muted)]">Not enough plays this week to rank artists yet. Statistics appear once real listening exists.</p>
            ) : (
              <ol className="mt-3 space-y-2">
                {stats.topArtists.slice(0, 5).map((artist, index) => (
                  <li key={artist.artist} className="flex items-center gap-2.5">
                    <span className="grid h-6 w-6 place-items-center rounded-lg bg-white/5 text-[10px] font-bold text-violet-200">{index + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-[12px] text-zinc-200">{artist.artist}</span>
                    <span className="text-[10px] tabular-nums text-[var(--color-dim)]">{artist.plays} plays</span>
                  </li>
                ))}
              </ol>
            )}
            <Link href="/stats" className="mt-3 inline-flex items-center gap-1 text-[11px] text-violet-300 hover:text-violet-200">
              <BarChart3 size={12} /> Full statistics
            </Link>
          </section>

          {!user.isPremium ? (
            <Link href="/premium" className="glass-soft card-hover flex items-center gap-3 p-4">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-400/12 text-amber-300">
                <Crown size={16} />
              </span>
              <div className="min-w-0">
                <p className="text-[12px] font-semibold text-white">MELO Premium</p>
                <p className="text-[11px] leading-relaxed text-[var(--color-muted)]">Scale features, not gatekeeping — see exactly what you get.</p>
              </div>
              <ArrowRight size={14} className="ml-auto text-[var(--color-dim)]" />
            </Link>
          ) : null}

          {botHealth && !botHealth.online ? (
            <p className="flex items-center gap-1.5 text-[10px] text-amber-300/80">
              <WifiOff size={11} /> Bot connected to Discord: no · v{botHealth.version}
            </p>
          ) : null}
        </div>
      </div>

      {activeServer ? (
        <p className="mt-5 flex items-center gap-1.5 text-[10px] text-[var(--color-dim)]">
          <Sparkles size={11} className="text-violet-400" /> Active server: {activeServer.name}
          {activeServer.memberCount ? ` · ${activeServer.memberCount.toLocaleString()} members` : ''}
        </p>
      ) : null}
    </>
  );
}

function SessionCard() {
  const player = usePlayerContext();
  const snapshot = player.snapshot;
  if (!snapshot) {
    return (
      <section className="glass relative overflow-hidden p-5">
        <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-violet-600/15 blur-3xl" />
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
          <div className="grid h-16 w-16 place-items-center rounded-2xl border border-violet-400/20 bg-violet-500/10">
            <Play size={26} className="text-violet-300" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold text-white">No active session</h2>
            <p className="mt-1 max-w-lg text-xs leading-relaxed text-[var(--color-muted)]">
              Start with a quick search above or open the player. MELO needs you to be in a voice channel in Discord — the dashboard
              can control playback but cannot move the bot into a channel on your behalf.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href="/player" className="btn btn-primary !py-1.5 text-xs">
                <Play size={13} /> Open player
              </Link>
              <Link href="/servers" className="btn btn-ghost !py-1.5 text-xs">
                Choose a server
              </Link>
            </div>
          </div>
        </div>
      </section>
    );
  }
  return (
    <section className="glass relative overflow-hidden p-5">
      <div className="pointer-events-none absolute -left-16 -top-20 h-56 w-56 rounded-full bg-violet-600/18 blur-3xl" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-white">
          <Radio size={16} className="text-emerald-400" /> Active session
        </h2>
        <div className="flex items-center gap-1.5">
          <Badge tone={snapshot.paused ? 'yellow' : 'green'}>{snapshot.paused ? 'Paused' : 'Playing'}</Badge>
          {snapshot.djMode ? <Badge tone="violet">DJ mode</Badge> : null}
          {snapshot.autoplay ? <Badge tone="blue">Autoplay</Badge> : null}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Artwork src={snapshot.current?.info.artworkUrl} alt={snapshot.current?.info.title ?? 'Cover'} size={64} rounded="rounded-2xl" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white">{snapshot.current?.info.title ?? 'Between tracks'}</p>
          <p className="truncate text-[11px] text-[var(--color-muted)]">{snapshot.current?.info.author ?? '—'}</p>
          <p className="mt-1 text-[10px] text-[var(--color-dim)]">
            {snapshot.voiceChannelName ?? 'voice'} · {snapshot.listenerCount} listeners · queue {snapshot.queue.length}
          </p>
        </div>
        <Link href="/player" className="btn btn-primary !py-1.5 text-xs">
          Control <ArrowRight size={12} />
        </Link>
      </div>
    </section>
  );
}
