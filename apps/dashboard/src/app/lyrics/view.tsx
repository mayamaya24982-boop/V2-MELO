'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ExternalLink, Loader2, Mic2, Music2, RefreshCw, Search, Sparkles } from 'lucide-react';
import clsx from 'clsx';
import { AppFrame, usePlayerContext } from '@/components/app-frame';
import { Artwork, Badge, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { GuildSwitcher, toast } from '@/components/shell';
import { formatDuration } from '@/lib/format';

interface LyricLine {
  timeMs: number;
  text: string;
}

interface LyricsPayload {
  id: string;
  title: string;
  artist: string;
  albumName: string | null;
  durationMs: number | null;
  instrumental: boolean;
  synced: boolean;
  lines: LyricLine[];
  provider: string;
  sourceUrl: string;
}

/**
 * Lyrics screen.
 *
 * Lines come from LRCLIB server-side and are cached in Postgres. When the
 * provider returns timestamps the page highlights the active line using the
 * *real* player position (the same clock that drives the seek bar), so the
 * highlight stays in sync even after seeking.
 */
export function LyricsView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

function Body() {
  const player = usePlayerContext();
  const snapshot = player.snapshot;
  const current = snapshot?.current ?? null;
  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [manualQuery, setManualQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [manualResult, setManualResult] = useState<LyricsPayload | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLParagraphElement>(null);

  const lookup = useCallback(async (title: string, artist?: string, durationMs?: number) => {
    setLoading(true);
    setReason(null);
    try {
      const params = new URLSearchParams({ title });
      if (artist) params.set('artist', artist);
      if (durationMs) params.set('durationMs', String(durationMs));
      const response = await fetch(`/api/lyrics?${params.toString()}`);
      const data = (await response.json()) as { lyrics: LyricsPayload | null; reason?: string };
      if (!response.ok && response.status !== 502 && response.status !== 504) throw new Error(data.reason ?? 'Lookup failed');
      setLyrics(data.lyrics);
      setReason(data.lyrics ? null : (data.reason ?? 'not_found'));
    } catch (error) {
      setReason((error as Error).message);
      setLyrics(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // Only refetch when the *identity* of the track changes — snapshots arrive
  // every second and must not trigger a lyrics request storm.
  const currentKey = current?.key ?? null;
  const currentTitle = current?.info.title ?? null;
  const currentAuthor = current?.info.author ?? null;
  const currentDuration = current?.info.durationMs ?? 0;
  useEffect(() => {
    if (!currentKey || !currentTitle) {
      setLyrics(null);
      setReason('no_track');
      return;
    }
    void lookup(currentTitle, currentAuthor ?? undefined, currentDuration || undefined);
  }, [currentKey, currentTitle, currentAuthor, currentDuration, lookup]);

  const activeIndex = lyrics?.synced
    ? lyrics.lines.reduce((best, line, index) => (line.timeMs <= player.positionMs ? index : best), -1)
    : -1;

  useEffect(() => {
    if (!autoScroll || activeIndex < 0 || !activeRef.current || !containerRef.current) return;
    const container = containerRef.current;
    const element = activeRef.current;
    const offset = element.offsetTop - container.clientHeight / 2 + element.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, offset), behavior: 'smooth' });
  }, [activeIndex, autoScroll]);

  const manualSearch = async () => {
    if (manualQuery.trim().length < 2) return;
    setSearching(true);
    try {
      const response = await fetch(`/api/lyrics?title=${encodeURIComponent(manualQuery.trim())}`);
      const data = (await response.json()) as { lyrics: LyricsPayload | null; reason?: string };
      setManualResult(data.lyrics);
      if (!data.lyrics) toast('No lyrics found for that query', 'info');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="animate-fade-up">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Lyrics</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <Mic2 size={22} className="text-violet-300" /> Sing along
          </h1>
        </div>
        <GuildSwitcher guilds={player.guilds} activeId={player.activeGuildId} onChange={player.setActiveGuild} loading={player.guildsLoading} />
      </header>

      <div className="grid gap-4 xl:grid-cols-[1.8fr_1fr]">
        <section className="glass flex min-h-[520px] flex-col overflow-hidden">
          <div className="flex items-center gap-3 border-b border-white/5 p-4">
            <Artwork src={current?.info.artworkUrl} alt={current?.info.title ?? 'No track'} size={54} rounded="rounded-xl" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold text-white">{current?.info.title ?? 'Nothing playing'}</p>
              <p className="truncate text-[11px] text-[var(--color-muted)]">{current?.info.author ?? 'Start a track to load lyrics'}</p>
            </div>
            <div className="flex flex-col items-end gap-1">
              {lyrics ? (
                <Badge tone={lyrics.synced ? 'green' : 'neutral'}>{lyrics.synced ? 'synced' : 'plain'}</Badge>
              ) : null}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="icon-btn !h-7 !w-7"
                  aria-label="Reload lyrics"
                  onClick={() => current && void lookup(current.info.title, current.info.author, current.info.durationMs)}
                >
                  <RefreshCw size={12} className={loading ? 'spin' : ''} />
                </button>
                {lyrics?.sourceUrl ? (
                  <a href={lyrics.sourceUrl} target="_blank" rel="noreferrer noopener" className="icon-btn !h-7 !w-7" aria-label="Open lyrics source">
                    <ExternalLink size={12} />
                  </a>
                ) : null}
              </div>
            </div>
          </div>

          <div ref={containerRef} className="relative min-h-0 flex-1 overflow-y-auto px-5 py-6 scroll-smooth">
            {loading ? (
              <div className="space-y-3">
                {Array.from({ length: 8 }).map((_, i) => (
                  <Skeleton key={i} className={clsx('h-5', i % 3 === 0 ? 'w-2/3' : i % 3 === 1 ? 'w-5/6' : 'w-1/2')} />
                ))}
              </div>
            ) : !current ? (
              <EmptyState
                icon={<Music2 size={24} />}
                title="No track playing"
                description="Lyrics follow the active player. Start a song in Discord or from the dashboard player, then return here."
              />
            ) : lyrics?.instrumental ? (
              <EmptyState icon={<Sparkles size={22} />} title="Instrumental" description="The provider flags this track as instrumental — there are no lyrics to display." />
            ) : !lyrics ? (
              <ErrorState
                title="Lyrics unavailable"
                description={
                  reason === 'timeout'
                    ? 'The lyrics provider timed out. Try reloading in a moment.'
                    : reason === 'provider_error'
                      ? 'The lyrics provider returned an error. MELO never invents lyrics, so nothing is shown.'
                      : 'LRCLIB has no entry for this track. Many unofficial uploads and remixes are not in the database.'
                }
                retry={
                  <button type="button" className="btn btn-ghost !text-xs" onClick={() => current && void lookup(current.info.title, current.info.author, current.info.durationMs)}>
                    <RefreshCw size={12} /> Try again
                  </button>
                }
              />
            ) : (
              <div className="space-y-1.5 pb-24">
                {lyrics.lines.map((line, index) => {
                  const isActive = index === activeIndex;
                  return (
                    <p
                      key={`${line.timeMs}-${index}`}
                      ref={isActive ? activeRef : undefined}
                      className={clsx(
                        'cursor-pointer rounded-lg px-2 py-1 text-[15px] leading-relaxed transition-colors',
                        isActive ? 'bg-violet-500/12 font-semibold text-white' : index < activeIndex ? 'text-[var(--color-dim)]' : 'text-zinc-300/85 hover:text-white'
                      )}
                      onClick={() => {
                        if (!lyrics.synced || line.timeMs < 0) return;
                        void player.send('seek', { positionMs: line.timeMs });
                      }}
                      title={lyrics.synced ? 'Jump to this line' : undefined}
                    >
                      {line.text}
                    </p>
                  );
                })}
                <div className="mt-6 flex items-center justify-between text-[10px] text-[var(--color-dim)]">
                  <span>Provided by {lyrics.provider} · community database</span>
                  {lyrics.durationMs ? <span>{formatDuration(lyrics.durationMs)}</span> : null}
                </div>
              </div>
            )}
          </div>

          {lyrics?.synced ? (
            <div className="flex items-center justify-between border-t border-white/5 px-4 py-2">
              <label className="flex items-center gap-2 text-[10.5px] text-[var(--color-muted)]">
                <input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)} className="h-3 w-3 accent-violet-500" />
                Auto-scroll with playback
              </label>
              <span className="text-[10px] tabular-nums text-[var(--color-dim)]">
                {activeIndex >= 0 ? `line ${activeIndex + 1} / ${lyrics.lines.length}` : 'waiting for the first line'}
              </span>
            </div>
          ) : null}
        </section>

        <div className="space-y-4">
          <section className="glass p-4">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
              <Search size={14} className="text-violet-300" /> Search lyrics
            </h2>
            <p className="mt-1 text-[10.5px] leading-relaxed text-[var(--color-muted)]">Look up any song by title — useful for planning a karaoke night.</p>
            <div className="mt-2 flex gap-1.5">
              <input
                value={manualQuery}
                onChange={(e) => setManualQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void manualSearch()}
                placeholder="Title — artist"
                className="input flex-1"
                aria-label="Search lyrics"
              />
              <button type="button" className="btn btn-primary !px-3 !py-2 text-xs" onClick={() => void manualSearch()} disabled={searching || manualQuery.trim().length < 2}>
                {searching ? <Loader2 size={12} className="spin" /> : <Search size={12} />}
              </button>
            </div>
            {manualResult ? (
              <div className="mt-3 max-h-64 overflow-y-auto rounded-xl border border-white/6 bg-black/25 p-3">
                <p className="text-[12px] font-semibold text-white">{manualResult.title}</p>
                <p className="text-[10.5px] text-[var(--color-muted)]">{manualResult.artist}</p>
                <div className="mt-2 space-y-0.5">
                  {manualResult.lines.slice(0, 30).map((line, index) => (
                    <p key={`${line.timeMs}-${index}`} className="text-[11.5px] leading-relaxed text-zinc-300">
                      {line.text}
                    </p>
                  ))}
                </div>
              </div>
            ) : null}
          </section>

          <section className="glass p-4">
            <div className="flex items-start gap-2 rounded-xl border border-violet-400/15 bg-violet-500/[0.06] p-2.5 text-[10.5px] leading-relaxed text-violet-200/85">
              <AlertCircle size={13} className="mt-0.5 shrink-0" />
              <span>
                MELO uses LRCLIB, a free community lyrics database. Results are cached for 6 hours and never rewritten — if a track is
                missing, the page says so instead of showing invented text.
              </span>
            </div>
            <div className="mt-3 space-y-1.5 text-[10.5px] text-[var(--color-muted)]">
              <p className="flex justify-between">
                <span>Provider</span> <span className="text-zinc-300">LRCLIB</span>
              </p>
              <p className="flex justify-between">
                <span>Sync source</span> <span className="text-zinc-300">{lyrics?.synced ? 'timestamped lines' : 'plain text'}</span>
              </p>
              <p className="flex justify-between">
                <span>Position</span> <span className="font-mono text-zinc-300">{formatDuration(player.positionMs)}</span>
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
