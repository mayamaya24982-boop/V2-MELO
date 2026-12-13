'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Link2, Loader2, Music2, Play, Plus, Search, Sparkles, Upload, WifiOff, ListPlus } from 'lucide-react';
import clsx from 'clsx';
import { AppFrame, usePlayerContext } from '@/components/app-frame';
import { Artwork, Badge, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { GuildSwitcher, toast } from '@/components/shell';
import { formatDuration } from '@/lib/format';

interface Track {
  identifier: string;
  title: string;
  author: string;
  durationMs: number;
  artworkUrl: string | null;
  uri: string | null;
  isStream?: boolean;
  sourceName: string | null;
}

const RECENT_KEY = 'melo.recentSearches';

export function SearchView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

function Body() {
  const player = usePlayerContext();
  const [query, setQuery] = useState('');
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [playlistName, setPlaylistName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [source, setSource] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(RECENT_KEY);
      if (stored) setRecent(JSON.parse(stored) as string[]);
    } catch {
      // ignore
    }
    inputRef.current?.focus();
  }, []);

  const remember = (value: string) => {
    setRecent((prev) => {
      const next = [value, ...prev.filter((item) => item !== value)].slice(0, 8);
      try {
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const runSearch = useCallback(
    async (value: string) => {
      const trimmed = value.trim();
      if (trimmed.length < 2) return;
      setLoading(true);
      setError(null);
      setPlaylistName(null);
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}&guildId=${player.activeGuildId ?? ''}`);
        const data = (await response.json()) as { tracks?: Track[]; error?: string; playlistName?: string | null; source?: string; offline?: boolean };
        if (!response.ok) throw new Error(data.error ?? data.error ?? 'Search failed');
        if (data.offline) throw new Error('The bot bridge is offline — searching requires live audio nodes.');
        setTracks(data.tracks ?? []);
        setPlaylistName(data.playlistName ?? null);
        setSource(data.source ?? null);
        remember(trimmed);
      } catch (err) {
        setError((err as Error).message);
        setTracks(null);
      } finally {
        setLoading(false);
      }
    },
    [player.activeGuildId]
  );

  const enqueue = async (list: Track[], mode: 'play-tracks' = 'play-tracks') => {
    const voiceChannelId = player.snapshot?.voiceChannelId;
    if (!voiceChannelId) {
      toast('Join a voice channel in Discord and run /join so MELO can play.', 'error');
      return;
    }
    const result = await player.send(mode, { tracks: list, voiceChannelId });
    toast(result.message, result.ok ? 'success' : 'error');
  };

  return (
    <div className="animate-fade-up">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Search</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <Search size={22} className="text-violet-300" /> Music search
          </h1>
        </div>
        <GuildSwitcher guilds={player.guilds} activeId={player.activeGuildId} onChange={player.setActiveGuild} loading={player.guildsLoading} />
      </header>

      <form
        className="glass mb-3 flex items-center gap-2 p-2"
        onSubmit={(event) => {
          event.preventDefault();
          void runSearch(query);
        }}
      >
        <Search size={16} className="ml-2 shrink-0 text-[var(--color-dim)]" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Song, artist, album — or paste a YouTube / SoundCloud / Spotify link"
          className="h-10 min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-[var(--color-dim)]"
          aria-label="Search query"
        />
        {loading ? <Loader2 size={15} className="spin shrink-0 text-violet-300" /> : null}
        <button type="submit" className="btn btn-primary shrink-0 !py-2 text-xs" disabled={query.trim().length < 2 || loading}>
          Search
        </button>
      </form>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {recent.length > 0 ? <Clock size={11} className="text-[var(--color-dim)]" /> : null}
        {recent.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => {
              setQuery(item);
              void runSearch(item);
            }}
            className="rounded-full border border-white/8 bg-white/[0.03] px-2.5 py-1 text-[10.5px] text-[var(--color-muted)] transition hover:border-violet-400/30 hover:text-white"
          >
            {item}
          </button>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.75fr_1fr]">
        <section className="glass min-h-[360px] p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-white">
              Results {tracks ? <span className="text-[var(--color-dim)]">· {tracks.length}</span> : null}
            </h2>
            {tracks && tracks.length > 0 ? (
              <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => void enqueue(tracks)}>
                <ListPlus size={13} /> Queue all
              </button>
            ) : null}
          </div>

          {error ? (
            <ErrorState description={error} retry={<button type="button" className="btn btn-ghost !text-xs" onClick={() => void runSearch(query)}>Retry</button>} />
          ) : loading ? (
            <div className="space-y-2">{Array.from({ length: 7 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
          ) : tracks === null ? (
            <EmptyState
              icon={<Music2 size={24} />}
              title="Search for anything"
              description="MELO queries the Lavalink audio nodes directly, so results are real playable tracks from the configured sources (YouTube, SoundCloud, Spotify metadata, and more)."
              action={
                <div className="flex flex-wrap justify-center gap-1.5">
                  {['lofi hip hop', 'daft punk', 'tamil hits 2026', 'jazz cafe'].map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      className="rounded-full border border-white/8 px-2.5 py-1 text-[10.5px] text-[var(--color-muted)] hover:border-violet-400/30 hover:text-white"
                      onClick={() => {
                        setQuery(suggestion);
                        void runSearch(suggestion);
                      }}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              }
            />
          ) : tracks.length === 0 ? (
            <EmptyState icon={<WifiOff size={22} />} title="No results" description="Nothing matched that query on the connected sources. Check the spelling or try a direct link." />
          ) : (
            <>
              {playlistName ? (
                <div className="mb-2 rounded-xl border border-violet-400/20 bg-violet-500/[0.06] px-3 py-2 text-[11px] text-violet-200">
                  Detected playlist <strong className="text-white">{playlistName}</strong> — “Queue all” adds every track at once.
                </div>
              ) : null}
              <ul className="divide-y divide-white/5">
                {tracks.map((track, index) => (
                  <li key={`${track.sourceName}:${track.identifier}-${index}`} className="group flex items-center gap-2.5 py-2">
                    <span className="w-4 text-right text-[10px] tabular-nums text-[var(--color-dim)]">{index + 1}</span>
                    <Artwork src={track.artworkUrl} alt={track.title} size={40} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium text-white">{track.title}</p>
                      <p className="truncate text-[10.5px] text-[var(--color-muted)]">
                        {track.author}
                        {track.sourceName ? ` · ${track.sourceName}` : ''}
                      </p>
                    </div>
                    <span className="hidden text-[10px] tabular-nums text-[var(--color-dim)] sm:block">
                      {track.isStream || !track.durationMs ? 'LIVE' : formatDuration(track.durationMs)}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <button type="button" className="icon-btn !h-8 !w-8" onClick={() => void enqueue([track])} aria-label={`Queue ${track.title}`}>
                        <Plus size={13} />
                      </button>
                      <button type="button" className="icon-btn !h-8 !w-8 text-violet-300" onClick={() => void enqueue([track])} aria-label={`Play ${track.title}`}>
                        <Play size={13} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <div className="space-y-4">
          <section className="glass p-4">
            <h2 className="text-[14px] font-semibold text-white">Sources</h2>
            <ul className="mt-2 space-y-1.5 text-[10.5px] leading-relaxed text-[var(--color-muted)]">
              {[
                ['YouTube', 'via youtube-source plugin (Lavalink built-in source is deprecated)'],
                ['SoundCloud', 'direct stream URLs'],
                ['Spotify / Apple / Deezer', 'metadata resolved by LavaSrc; playback needs a matching search provider'],
                ['HTTP / attachments', 'direct links and validated uploads (MP3, WAV, FLAC, OGG, M4A, AAC)']
              ].map(([name, note]) => (
                <li key={name} className="rounded-lg border border-white/5 bg-black/20 p-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-white">
                    <Link2 size={10} className="text-violet-300" /> {name}
                  </p>
                  <p className="mt-0.5">{note}</p>
                </li>
              ))}
            </ul>
            {source ? <Badge tone="neutral" className="mt-2">last search source: {source}</Badge> : null}
          </section>

          <section className="glass p-4">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
              <Upload size={13} className="text-violet-300" /> Upload audio
            </h2>
            <p className="mt-1 text-[10.5px] leading-relaxed text-[var(--color-muted)]">
              Send an audio file to Discord with <code className="text-violet-200">/play</code> while attaching the file — MELO validates the
              container, extracts metadata and transcodes it for the voice node. Uploads are deleted after the track finishes.
            </p>
            <Link href="/settings" className="btn btn-ghost mt-2 w-full !py-1.5 text-[11px]">
              Review upload limits
            </Link>
          </section>

          <section className="glass-soft p-4">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-white">
              <Sparkles size={12} className="text-violet-300" /> Want better results?
            </p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-[var(--color-muted)]">
              Paste an exact link for the best match. Text searches use the node's configured search platform and can return covers,
              remixes and live versions.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
