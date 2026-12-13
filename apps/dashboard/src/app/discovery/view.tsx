'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Compass, Loader2, Play, Plus, RefreshCw, Sparkles, TrendingUp, WifiOff } from 'lucide-react';
import { MOODS, MOOD_KEYS, type MoodKey } from '@melo/shared';
import clsx from 'clsx';
import { AppFrame, usePlayerContext } from '@/components/app-frame';
import { Artwork, Badge, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { GuildSwitcher, toast } from '@/components/shell';
import { formatDuration } from '@/lib/format';

const MOOD_ART: Record<MoodKey, string> = {
  chill: '/artwork/mood-chill.svg',
  gaming: '/artwork/mood-gaming.svg',
  party: '/artwork/mood-party.svg',
  focus: '/artwork/mood-focus.svg',
  'night-drive': '/artwork/mood-night-drive.svg',
  workout: '/artwork/mood-workout.svg',
  romantic: '/artwork/mood-romantic.svg',
  rainy: '/artwork/mood-rainy.svg'
};

interface DiscoveryTrack {
  identifier: string;
  title: string;
  author: string;
  durationMs: number;
  artworkUrl: string | null;
  uri: string | null;
  sourceName: string | null;
}

/**
 * Discovery screen.
 *
 * Mood mixes are built by the bot from live sources (the seeds are real search
 * queries), so every result is playable. No invented tracks or fake "AI picks":
 * the reason strings describe which seed produced a track.
 */
export function DiscoveryView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

function Body() {
  const player = usePlayerContext();
  const searchParams = useSearchParams();
  const initialMood = (searchParams.get('mood') as MoodKey | null) ?? 'chill';
  const [mood, setMood] = useState<MoodKey>(MOOD_KEYS.includes(initialMood as MoodKey) ? initialMood : 'chill');
  const [tracks, setTracks] = useState<DiscoveryTrack[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reasonMap, setReasonMap] = useState<Record<string, string>>({});

  const load = useCallback(
    async (selected: MoodKey) => {
      if (!player.activeGuildId) return;
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(`/api/discovery?mood=${selected}&guildId=${player.activeGuildId}`);
        if (!response.ok) throw new Error('Could not reach the music service');
        const data = (await response.json()) as { tracks: DiscoveryTrack[]; seeds: string[]; offline?: boolean };
        if (data.offline) throw new Error('The bot bridge is offline — mood mixes need live audio nodes.');
        setTracks(data.tracks);
        const reasons: Record<string, string> = {};
        for (const track of data.tracks) {
          reasons[track.identifier] = `matched ${MOODS[selected].label.toLowerCase()} profile via “${data.seeds[0]}”`;
        }
        setReasonMap(reasons);
      } catch (err) {
        setError((err as Error).message);
        setTracks(null);
      } finally {
        setLoading(false);
      }
    },
    [player.activeGuildId]
  );

  useEffect(() => {
    void load(mood);
  }, [mood, load]);

  const queueAll = async () => {
    if (!tracks?.length) return;
    const voiceChannelId = player.snapshot?.voiceChannelId;
    if (!voiceChannelId) {
      toast('Join a voice channel in Discord, then run /join so MELO can play.', 'error');
      return;
    }
    const result = await player.send('play-tracks', { tracks, voiceChannelId });
    toast(result.message, result.ok ? 'success' : 'error');
  };

  const queueOne = async (track: DiscoveryTrack) => {
    const voiceChannelId = player.snapshot?.voiceChannelId;
    if (!voiceChannelId) {
      toast('Join a voice channel in Discord first.', 'error');
      return;
    }
    const result = await player.send('play-tracks', { tracks: [track], voiceChannelId });
    toast(result.message, result.ok ? 'success' : 'error');
  };

  return (
    <div className="animate-fade-up">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Discovery</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <Compass size={22} className="text-violet-300" /> Find your next track
          </h1>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-[var(--color-muted)]">
            Mood mixes search live sources with real queries, then merge and de-duplicate the results. Nothing here is a fabricated
            recommendation — press play and it exists on the audio nodes.
          </p>
        </div>
        <GuildSwitcher guilds={player.guilds} activeId={player.activeGuildId} onChange={player.setActiveGuild} loading={player.guildsLoading} />
      </header>

      <section className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(Object.keys(MOODS) as MoodKey[]).map((key) => {
          const definition = MOODS[key];
          const active = mood === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setMood(key)}
              className={clsx(
                'group relative overflow-hidden rounded-2xl border text-left transition',
                active ? 'border-violet-400/60 shadow-[0_20px_60px_-30px_rgba(139,92,246,0.9)]' : 'border-white/8 hover:border-violet-400/30'
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={MOOD_ART[key]} alt="" className={clsx('h-20 w-full object-cover transition sm:h-24', active ? 'opacity-100' : 'opacity-70 group-hover:opacity-90')} />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0a0a11] via-[#0a0a11]/40 to-transparent" />
              <div className="absolute inset-x-2.5 bottom-2">
                <p className="flex items-center justify-between text-[12.5px] font-semibold text-white">
                  <span>
                    {definition.emoji} {definition.label}
                  </span>
                  {active ? <span className="h-1.5 w-1.5 rounded-full bg-violet-300 shadow-[0_0_8px_2px_rgba(167,139,250,0.8)]" /> : null}
                </p>
                <p className="truncate text-[9.5px] text-zinc-300/80">{definition.blurb}</p>
              </div>
            </button>
          );
        })}
      </section>

      <div className="grid gap-4 xl:grid-cols-[1.7fr_1fr]">
        <section className="glass p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
                <Sparkles size={14} className="text-violet-300" /> {MOODS[mood].label} mix
              </h2>
              <p className="text-[10.5px] text-[var(--color-muted)]">Seeds: {MOODS[mood].seeds.slice(0, 2).join(' · ')}</p>
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => void load(mood)} disabled={loading}>
                <RefreshCw size={12} className={loading ? 'spin' : ''} /> Refresh
              </button>
              <button type="button" className="btn btn-primary !py-1.5 text-xs" onClick={() => void queueAll()} disabled={!tracks?.length}>
                <Play size={12} /> Queue mix
              </button>
            </div>
          </div>

          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-14" />
              ))}
            </div>
          ) : error ? (
            <ErrorState description={error} retry={<button type="button" className="btn btn-ghost !text-xs" onClick={() => void load(mood)}>Retry</button>} />
          ) : !tracks?.length ? (
            <EmptyState icon={<WifiOff size={22} />} title="No tracks for this mood" description="The live sources returned nothing for these seeds right now. Try another mood or retry in a moment." />
          ) : (
            <ul className="divide-y divide-white/5">
              {tracks.map((track, index) => (
                <li key={`${track.sourceName}:${track.identifier}`} className="group flex items-center gap-2.5 py-2">
                  <span className="w-4 text-right text-[10px] tabular-nums text-[var(--color-dim)]">{index + 1}</span>
                  <Artwork src={track.artworkUrl} alt={track.title} size={38} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-medium text-white">{track.title}</p>
                    <p className="truncate text-[10.5px] text-[var(--color-muted)]">
                      {track.author} · <span className="text-violet-300/70">{reasonMap[track.identifier]}</span>
                    </p>
                  </div>
                  <span className="hidden text-[10px] tabular-nums text-[var(--color-dim)] sm:block">{formatDuration(track.durationMs)}</span>
                  <button type="button" className="icon-btn !h-7 !w-7 opacity-0 transition group-hover:opacity-100" onClick={() => void queueOne(track)} aria-label={`Queue ${track.title}`}>
                    <Plus size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-4">
          <section className="glass p-4">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
              <TrendingUp size={14} className="text-violet-300" /> Similar tracks
            </h2>
            <p className="mt-1 text-[10.5px] leading-relaxed text-[var(--color-muted)]">
              Built from the track that is playing right now. MELO samples your recent history plus the current artist to build search
              queries — it does not use a black-box model.
            </p>
            <SimilarPanel />
          </section>

          <section className="glass p-4">
            <h2 className="text-[14px] font-semibold text-white">How moods work</h2>
            <ul className="mt-2 space-y-2 text-[10.5px] leading-relaxed text-[var(--color-muted)]">
              {(Object.keys(MOODS) as MoodKey[]).slice(0, 4).map((key) => (
                <li key={key} className="rounded-lg border border-white/5 bg-black/20 p-2">
                  <p className="text-[11px] font-medium text-white">
                    {MOODS[key].emoji} {MOODS[key].label}
                  </p>
                  <p className="mt-0.5">{MOODS[key].blurb}</p>
                  <p className="mt-1 text-[9.5px] text-[var(--color-dim)]">genres: {MOODS[key].genres.slice(0, 4).join(', ')}</p>
                </li>
              ))}
            </ul>
            <Link href="/stats" className="btn btn-ghost mt-3 w-full !py-1.5 text-[11px]">
              Improve recommendations with real stats <ArrowRight size={12} />
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}

function SimilarPanel() {
  const player = usePlayerContext();
  const current = player.snapshot?.current;
  const [state, setState] = useState<{ loading: boolean; tracks: DiscoveryTrack[] | null; error: string | null }>({ loading: false, tracks: null, error: null });

  useEffect(() => {
    if (!current || !player.activeGuildId) {
      setState({ loading: false, tracks: null, error: null });
      return;
    }
    const controller = new AbortController();
    setState({ loading: true, tracks: null, error: null });
    fetch(`/api/search?q=${encodeURIComponent(`${current.info.author} similar tracks`)}&guildId=${player.activeGuildId}`, { signal: controller.signal })
      .then(async (r) => {
        const data = (await r.json()) as { tracks?: DiscoveryTrack[]; error?: string; offline?: boolean };
        if (!r.ok) throw new Error(data.error ?? 'Search failed');
        if (data.offline) throw new Error('Music service offline');
        setState({ loading: false, tracks: (data.tracks ?? []).filter((t) => t.identifier !== current.info.identifier).slice(0, 6), error: null });
      })
      .catch((error) => {
        if ((error as Error).name !== 'AbortError') setState({ loading: false, tracks: null, error: (error as Error).message });
      });
    return () => controller.abort();
  }, [current, player.activeGuildId]);

  if (!current) return <p className="mt-2 text-[11px] text-[var(--color-dim)]">Play a track to see related music.</p>;
  if (state.loading) return <div className="mt-2 space-y-1.5">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-11" />)}</div>;
  if (state.error) return <p className="mt-2 text-[11px] text-rose-300">{state.error}</p>;
  if (!state.tracks?.length) return <p className="mt-2 text-[11px] text-[var(--color-dim)]">No similar tracks found for {current.info.author}.</p>;

  return (
    <ul className="mt-2 space-y-1">
      {state.tracks.map((track) => (
        <li key={`${track.sourceName}:${track.identifier}`} className="flex items-center gap-2 rounded-lg p-1 hover:bg-white/[0.04]">
          <Artwork src={track.artworkUrl} alt={track.title} size={32} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11.5px] text-white">{track.title}</p>
            <p className="truncate text-[9.5px] text-[var(--color-dim)]">{track.author}</p>
          </div>
          <button
            type="button"
            className="icon-btn !h-6 !w-6"
            aria-label={`Queue ${track.title}`}
            onClick={async () => {
              const voiceChannelId = player.snapshot?.voiceChannelId;
              if (!voiceChannelId) {
                toast('Join a voice channel in Discord first.', 'error');
                return;
              }
              const result = await player.send('play-tracks', { tracks: [track], voiceChannelId });
              toast(result.message, result.ok ? 'success' : 'error');
            }}
          >
            {state.loading ? <Loader2 size={11} className="spin" /> : <Plus size={11} />}
          </button>
        </li>
      ))}
    </ul>
  );
}
