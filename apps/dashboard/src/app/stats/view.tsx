'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Activity, BarChart3, Clock, Crown, Disc3, Flame, Mic2, Music4, Timer, TrendingUp } from 'lucide-react';
import type { StatsOverview } from '@melo/shared';
import clsx from 'clsx';
import { AppFrame } from '@/components/app-frame';
import { Artwork, Badge, EmptyState, ErrorState, Skeleton, StatTile } from '@/components/ui';
import { compactNumber, formatDurationShort } from '@/lib/format';

const RANGES = [
  { key: 'week', label: '7 days' },
  { key: 'month', label: '30 days' },
  { key: 'year', label: '1 year' },
  { key: 'all', label: 'All time' }
] as const;

type Range = (typeof RANGES)[number]['key'];

export function StatsView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

function Body() {
  const [range, setRange] = useState<Range>('month');
  const [stats, setStats] = useState<StatsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (selected: Range) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/stats?range=${selected}`);
      if (response.status === 401) throw new Error('Sign in to see your statistics.');
      if (!response.ok) throw new Error('Could not load statistics');
      const data = (await response.json()) as { stats: StatsOverview };
      setStats(data.stats);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(range);
  }, [range, load]);

  const maxDaily = stats ? Math.max(1, ...stats.daily.map((d) => d.listeningMs)) : 1;
  const maxArtist = stats ? Math.max(1, ...stats.topArtists.map((a) => a.plays)) : 1;
  const hasData = Boolean(stats && stats.tracksPlayed > 0);

  return (
    <div className="animate-fade-up">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Statistics</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <BarChart3 size={22} className="text-violet-300" /> Your listening, honestly
          </h1>
          <p className="mt-1 text-xs text-[var(--color-muted)]">Every value is computed from rows MELO actually recorded. No estimated metrics.</p>
        </div>
        <div className="flex items-center gap-1 rounded-xl border border-white/6 bg-black/25 p-1">
          {RANGES.map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => setRange(option.key)}
              className={clsx('rounded-lg px-3 py-1.5 text-[11.5px] font-medium transition', range === option.key ? 'bg-violet-500/20 text-white' : 'text-[var(--color-muted)] hover:text-white')}
            >
              {option.label}
            </button>
          ))}
        </div>
      </header>

      {error ? <ErrorState description={error} retry={<button type="button" className="btn btn-ghost !text-xs" onClick={() => void load(range)}>Retry</button>} /> : null}

      {loading ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
          <Skeleton className="h-56" />
          <div className="grid gap-3 lg:grid-cols-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-64" />)}</div>
        </div>
      ) : !hasData ? (
        <EmptyState
          icon={<Activity size={26} />}
          title="Not enough data yet"
          description="Statistics fill in as MELO records real plays in your servers. Nothing is fabricated to make this page look busy."
          action={<Link href="/search" className="btn btn-primary !text-xs">Play something</Link>}
        />
      ) : (
        <div className="space-y-3">
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile label="Listening time" value={formatDurationShort(stats!.totalListeningMs)} hint={range === 'all' ? 'all time' : `last ${RANGES.find((r) => r.key === range)?.label}`} icon={<Clock size={18} />} accent />
            <StatTile label="Tracks played" value={compactNumber(stats!.tracksPlayed)} hint={`${stats!.uniqueTracks} unique tracks`} icon={<Disc3 size={18} />} />
            <StatTile label="Artists" value={compactNumber(stats!.uniqueArtists)} hint="distinct artists" icon={<Mic2 size={18} />} />
            <StatTile label="Average per play" value={stats!.tracksPlayed ? formatDurationShort(Math.round(stats!.totalListeningMs / stats!.tracksPlayed)) : '—'} hint={`${stats!.favouriteSongs} favourites`} icon={<Timer size={18} />} />
          </section>

          <section className="glass p-4">
            <div className="mb-3 flex items-end justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
                  <TrendingUp size={14} className="text-violet-300" /> Daily listening
                </h2>
                <p className="text-[10.5px] text-[var(--color-muted)]">Last {stats!.daily.length} days with activity · bars scale to the busiest day</p>
              </div>
              <Badge tone="neutral">peak {formatDurationShort(maxDaily)}</Badge>
            </div>
            <div className="flex h-40 items-end gap-1 overflow-x-auto pb-1">
              {stats!.daily.map((day) => (
                <div key={day.date} className="group flex min-w-[14px] flex-1 flex-col items-center justify-end gap-1" title={`${day.date}: ${formatDurationShort(day.listeningMs)} · ${day.plays} plays`}>
                  <span className="text-[8px] tabular-nums text-[var(--color-dim)] opacity-0 transition group-hover:opacity-100">{Math.round(day.listeningMs / 60000)}m</span>
                  <div
                    className="w-full rounded-t-[3px] bg-gradient-to-t from-violet-700/40 to-violet-400/80 transition group-hover:from-violet-600/60 group-hover:to-violet-300"
                    style={{ height: `${Math.max(3, (day.listeningMs / maxDaily) * 100)}%` }}
                  />
                  <span className="hidden text-[8px] text-[var(--color-dim)] sm:block">{day.date.slice(5)}</span>
                </div>
              ))}
            </div>
          </section>

          <div className="grid gap-3 lg:grid-cols-2">
            <section className="glass p-4">
              <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
                <Mic2 size={14} className="text-violet-300" /> Top artists
              </h2>
              {stats!.topArtists.length === 0 ? (
                <p className="mt-2 text-[11px] text-[var(--color-dim)]">No artist data in this range.</p>
              ) : (
                <ol className="mt-2 space-y-2">
                  {stats!.topArtists.map((artist, index) => (
                    <li key={artist.artist} className="flex items-center gap-2.5">
                      <span className={clsx('grid h-6 w-6 shrink-0 place-items-center rounded-lg text-[10px] font-bold', index === 0 ? 'bg-amber-400/20 text-amber-300' : 'bg-white/5 text-violet-200')}>
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="truncate text-[12px] text-white">{artist.artist}</p>
                          <p className="shrink-0 text-[10px] tabular-nums text-[var(--color-dim)]">
                            {artist.plays} · {formatDurationShort(artist.listeningMs)}
                          </p>
                        </div>
                        <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/6">
                          <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-300" style={{ width: `${(artist.plays / maxArtist) * 100}%` }} />
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <section className="glass p-4">
              <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
                <Flame size={14} className="text-orange-300" /> Most played tracks
              </h2>
              {stats!.topTracks.length === 0 ? (
                <p className="mt-2 text-[11px] text-[var(--color-dim)]">No track data in this range.</p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {stats!.topTracks.map((track, index) => (
                    <li key={`${track.title}-${track.author}`} className="flex items-center gap-2.5 rounded-lg p-1 hover:bg-white/[0.03]">
                      <span className="w-4 text-right text-[10px] tabular-nums text-[var(--color-dim)]">{index + 1}</span>
                      <Artwork src={track.coverUrl} alt={track.title} size={32} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] text-white">{track.title}</p>
                        <p className="truncate text-[10px] text-[var(--color-dim)]">{track.author}</p>
                      </div>
                      <Badge tone="violet">{track.plays}×</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="glass p-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-white/6 bg-black/20 p-3">
                <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-[var(--color-dim)]">
                  <Music4 size={11} /> Library
                </p>
                <p className="mt-1 text-xl font-semibold text-white">{stats!.playlists}</p>
                <p className="text-[10px] text-[var(--color-muted)]">playlists created</p>
              </div>
              <div className="rounded-xl border border-white/6 bg-black/20 p-3">
                <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-[var(--color-dim)]">
                  <Crown size={11} /> Favourites
                </p>
                <p className="mt-1 text-xl font-semibold text-white">{stats!.favouriteSongs}</p>
                <p className="text-[10px] text-[var(--color-muted)]">saved tracks</p>
              </div>
              <div className="rounded-xl border border-white/6 bg-black/20 p-3">
                <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-[var(--color-dim)]">
                  <Timer size={11} /> Range
                </p>
                <p className="mt-1 text-[12px] font-medium text-white">
                  {stats!.range.from ? new Date(stats!.range.from).toLocaleDateString() : 'first play'} → {new Date(stats!.range.to).toLocaleDateString()}
                </p>
                <p className="text-[10px] text-[var(--color-muted)]">UTC dates</p>
              </div>
            </div>
            <p className="mt-3 text-[10px] leading-relaxed text-[var(--color-dim)]">
              Time-zone note: days are grouped in UTC by the database. Partial plays count toward listening time but only completed tracks
              increment “completed” counters used by autoplay.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
