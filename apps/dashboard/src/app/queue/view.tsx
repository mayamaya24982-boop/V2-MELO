'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  ArrowDown, ArrowUp, Bookmark, ChevronLeft, ChevronRight, Clock, Download, ListMusic, Play, Repeat, Save,
  Shuffle, Sparkles, Trash2, Trophy, Users, X
} from 'lucide-react';
import type { NormalizedTrack, SavedQueueRecord } from '@melo/shared';
import clsx from 'clsx';
import { AppFrame, usePlayerContext } from '@/components/app-frame';
import { Artwork, Badge, EmptyState, Progress, StatTile } from '@/components/ui';
import { GuildSwitcher, toast } from '@/components/shell';
import { formatDuration, formatDurationShort } from '@/lib/format';

const PAGE_SIZE = 12;

export function QueueView() {
  return (
    <AppFrame>
      <QueueBody />
    </AppFrame>
  );
}

function QueueBody() {
  const player = usePlayerContext();
  const snapshot = player.snapshot;
  const [page, setPage] = useState(0);
  const [saved, setSaved] = useState<SavedQueueRecord[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const queue = snapshot?.queue ?? [];

  const pageCount = Math.max(1, Math.ceil(queue.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visible = queue.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const totalMs = useMemo(() => queue.reduce((sum, track) => sum + (track.info.durationMs || 0), 0), [queue]);
  const uniqueRequesters = useMemo(() => new Set(queue.map((t) => t.requester?.id ?? 'auto')).size, [queue]);

  const loadSaved = async () => {
    const response = await fetch('/api/sessions');
    if (!response.ok) {
      toast('Could not load saved sessions', 'error');
      return;
    }
    const data = (await response.json()) as { sessions: SavedQueueRecord[] };
    setSaved(data.sessions);
  };

  const saveQueue = async () => {
    const name = window.prompt('Name this saved queue', `Session ${new Date().toLocaleDateString()}`);
    if (!name) return;
    const result = await player.send('save-queue', { name });
    toast(result.message, result.ok ? 'success' : 'error');
    if (result.ok) void loadSaved();
  };

  const move = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= queue.length) return;
    const result = await player.send('move-track', { from: index, to: target });
    if (!result.ok) toast(result.message, 'error');
  };

  const toggleSelect = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="animate-fade-up">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Queue</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">Up next</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <GuildSwitcher guilds={player.guilds} activeId={player.activeGuildId} onChange={player.setActiveGuild} loading={player.guildsLoading} />
          <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => void player.send('shuffle')} disabled={queue.length < 2}>
            <Shuffle size={13} /> Shuffle
          </button>
          <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => void saveQueue()} disabled={queue.length === 0}>
            <Save size={13} /> Save
          </button>
          <button
            type="button"
            className="btn btn-danger !py-1.5 text-xs"
            disabled={queue.length === 0}
            onClick={() => {
              if (!window.confirm(`Clear all ${queue.length} queued tracks?`)) return;
              void player.send('clear-queue').then((r) => toast(r.message, r.ok ? 'success' : 'error'));
            }}
          >
            <Trash2 size={13} /> Clear
          </button>
        </div>
      </header>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Queued" value={String(queue.length)} hint={snapshot ? `max ${'500'} per server` : 'no session'} icon={<ListMusic size={17} />} accent />
        <StatTile label="Total runtime" value={formatDurationShort(totalMs)} hint="including current" icon={<Clock size={17} />} />
        <StatTile label="Requesters" value={String(uniqueRequesters)} hint="fair rotation aware" icon={<Users size={17} />} />
        <StatTile label="Fair queue" value={snapshot ? 'balanced' : '—'} hint="windowed quota" icon={<Trophy size={17} />} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.7fr_1fr]">
        <section className="glass p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-white">Track list</h2>
            <span className="text-[11px] text-[var(--color-dim)]">
              page {safePage + 1} / {pageCount}
            </span>
          </div>

          {queue.length === 0 ? (
            <EmptyState
              icon={<ListMusic size={24} />}
              title="The queue is empty"
              description="Queue tracks from search or drop in a playlist. Autoplay will also add recommendations once a track is playing."
              action={
                <div className="flex gap-2">
                  <Link href="/search" className="btn btn-primary !text-xs">
                    Search music
                  </Link>
                  <Link href="/playlists" className="btn btn-ghost !text-xs">
                    Open playlists
                  </Link>
                </div>
              }
            />
          ) : (
            <>
              <ul className="space-y-1">
                {visible.map((track, visibleIndex) => {
                  const absoluteIndex = safePage * PAGE_SIZE + visibleIndex;
                  return (
                    <li
                      key={`${track.key}-${absoluteIndex}`}
                      className={clsx(
                        'group flex items-center gap-2.5 rounded-xl border px-2 py-1.5 transition',
                        selected.has(track.key) ? 'border-violet-400/40 bg-violet-500/10' : 'border-transparent hover:bg-white/[0.04]'
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(track.key)}
                        onChange={() => toggleSelect(track.key)}
                        className="h-3.5 w-3.5 accent-violet-500"
                        aria-label={`Select ${track.info.title}`}
                      />
                      <span className="w-5 text-right text-[10px] tabular-nums text-[var(--color-dim)]">{absoluteIndex + 1}</span>
                      <Artwork src={track.info.artworkUrl} alt={track.info.title} size={38} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-medium text-white">{track.info.title}</p>
                        <p className="truncate text-[10.5px] text-[var(--color-muted)]">
                          {track.info.author}
                          {track.requester ? ` · ${track.requester.username}` : ' · autoplay'}
                        </p>
                      </div>
                      <span className="hidden text-[10px] tabular-nums text-[var(--color-dim)] sm:block">{formatDuration(track.info.durationMs)}</span>
                      <div className="flex items-center gap-0.5 opacity-70 transition group-hover:opacity-100">
                        <button type="button" className="icon-btn !h-7 !w-7" onClick={() => void move(absoluteIndex, -1)} disabled={absoluteIndex === 0} aria-label="Move up">
                          <ArrowUp size={12} />
                        </button>
                        <button type="button" className="icon-btn !h-7 !w-7" onClick={() => void move(absoluteIndex, 1)} disabled={absoluteIndex === queue.length - 1} aria-label="Move down">
                          <ArrowDown size={12} />
                        </button>
                        <button type="button" className="icon-btn !h-7 !w-7" onClick={() => void player.send('jump-track', { index: absoluteIndex })} aria-label="Play now">
                          <Play size={12} />
                        </button>
                        <button type="button" className="icon-btn !h-7 !w-7 text-rose-300" onClick={() => void player.send('remove-track', { index: absoluteIndex })} aria-label="Remove">
                          <X size={12} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-4 flex items-center justify-between border-t border-white/5 pt-3">
                <button type="button" className="btn btn-ghost !py-1.5 text-xs" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
                  <ChevronLeft size={13} /> Prev
                </button>
                <div className="flex items-center gap-1">
                  {Array.from({ length: pageCount }).slice(0, 7).map((_, index) => (
                    <button
                      key={index}
                      type="button"
                      onClick={() => setPage(index)}
                      className={clsx('h-6 w-6 rounded-lg text-[11px] transition', index === safePage ? 'bg-violet-500/25 text-white' : 'text-[var(--color-dim)] hover:bg-white/5')}
                    >
                      {index + 1}
                    </button>
                  ))}
                  {pageCount > 7 ? <span className="text-[10px] text-[var(--color-dim)]">…</span> : null}
                </div>
                <button type="button" className="btn btn-ghost !py-1.5 text-xs" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>
                  Next <ChevronRight size={13} />
                </button>
              </div>
            </>
          )}
        </section>

        <div className="space-y-4">
          <section className="glass p-5">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-white">
              <Sparkles size={15} className="text-violet-300" /> Session controls
            </h2>
            <div className="mt-3 space-y-2">
              <ToggleRow
                label="Autoplay"
                hint="Continue with similar tracks when the queue empties"
                checked={snapshot?.autoplay ?? false}
                onChange={(value) => void player.send('autoplay', { enabled: value }).then((r) => toast(r.message, r.ok ? 'success' : 'error'))}
                disabled={!snapshot}
              />
              <ToggleRow
                label="DJ mode"
                hint="Only DJs and the requester can skip or remove tracks"
                checked={snapshot?.djMode ?? false}
                onChange={(value) => void player.send('dj-mode', { enabled: value }).then((r) => toast(r.message, r.ok ? 'success' : 'error'))}
                disabled={!snapshot}
              />
              <div className="flex items-center justify-between rounded-xl border border-white/6 bg-black/20 px-3 py-2">
                <div>
                  <p className="text-[12px] font-medium text-white">Repeat</p>
                  <p className="text-[10px] text-[var(--color-dim)]">off · track · queue</p>
                </div>
                <div className="flex gap-1">
                  {(['off', 'track', 'queue'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void player.send('repeat', { mode })}
                      className={clsx(
                        'rounded-lg px-2 py-1 text-[11px] capitalize transition',
                        snapshot?.repeat === mode ? 'bg-violet-500/25 text-white' : 'text-[var(--color-dim)] hover:bg-white/5'
                      )}
                    >
                      {mode === 'off' ? <Repeat size={12} className="opacity-50" /> : mode}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="glass p-5">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-[15px] font-semibold text-white">
                <Bookmark size={15} className="text-violet-300" /> Saved queues
              </h2>
              <button type="button" className="text-[11px] text-violet-300 hover:text-violet-200" onClick={() => void loadSaved()}>
                Refresh
              </button>
            </div>
            {saved === null ? (
              <button type="button" className="btn btn-ghost w-full !text-xs" onClick={() => void loadSaved()}>
                <Download size={13} /> Load saved sessions
              </button>
            ) : saved.length === 0 ? (
              <p className="text-xs leading-relaxed text-[var(--color-muted)]">
                No saved queues yet. Use <strong className="text-white">Save</strong> above to snapshot the current queue — it can be restored later, even after a restart.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {saved.map((record) => (
                  <li key={record.id} className="rounded-xl border border-white/6 bg-black/20 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-[12px] font-medium text-white">{record.name}</p>
                      <Badge tone="neutral">{record.size} tracks</Badge>
                    </div>
                    <p className="mt-0.5 text-[10px] text-[var(--color-dim)]">{new Date(record.createdAt).toLocaleString()}</p>
                    <div className="mt-2 flex gap-1.5">
                      <button
                        type="button"
                        className="btn btn-primary !px-2.5 !py-1 text-[11px]"
                        onClick={async () => {
                          const response = await fetch('/api/sessions', {
                            method: 'POST',
                            headers: { 'content-type': 'application/json' },
                            body: JSON.stringify({ id: record.id, guildId: player.activeGuildId })
                          });
                          const data = (await response.json()) as { tracks?: NormalizedTrack[]; error?: string };
                          if (!response.ok || !data.tracks) {
                            toast(data.error ?? 'Could not load that session', 'error');
                            return;
                          }
                          const voiceChannelId = snapshot?.voiceChannelId;
                          if (!voiceChannelId) {
                            toast('Join a voice channel in Discord first.', 'error');
                            return;
                          }
                          const result = await player.send('play-tracks', { tracks: data.tracks.map((t) => ({ ...t.info, artworkUrl: t.info.artworkUrl })), voiceChannelId });
                          toast(result.message, result.ok ? 'success' : 'error');
                        }}
                      >
                        <Play size={11} /> Restore
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost !px-2.5 !py-1 text-[11px] text-rose-300"
                        onClick={async () => {
                          await fetch(`/api/sessions?id=${record.id}`, { method: 'DELETE' });
                          setSaved(saved.filter((item) => item.id !== record.id));
                          toast('Saved queue removed', 'success');
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {selected.size > 0 ? (
            <section className="glass p-4">
              <p className="text-[11px] text-[var(--color-muted)]">{selected.size} selected</p>
              <button
                type="button"
                className="btn btn-primary mt-2 w-full !text-xs"
                onClick={async () => {
                  const tracks = queue.filter((t) => selected.has(t.key));
                  for (let i = tracks.length - 1; i >= 0; i -= 1) {
                    const index = queue.findIndex((t) => t.key === tracks[i]!.key);
                    if (index >= 0) await player.send('remove-track', { index });
                  }
                  setSelected(new Set());
                  toast(`Removed ${tracks.length} tracks`, 'success');
                }}
              >
                Remove selected
              </button>
            </section>
          ) : null}
        </div>
      </div>

      {snapshot?.current ? (
        <section className="glass mt-4 p-4">
          <p className="mb-1 text-[10px] uppercase tracking-[0.16em] text-[var(--color-dim)]">Now playing</p>
          <div className="flex items-center gap-3">
            <Artwork src={snapshot.current.info.artworkUrl} alt={snapshot.current.info.title} size={44} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-white">{snapshot.current.info.title}</p>
              <p className="truncate text-[11px] text-[var(--color-muted)]">{snapshot.current.info.author}</p>
              <Progress value={player.positionMs} max={snapshot.durationMs || 1} className="mt-1.5 max-w-md" />
            </div>
            <span className="text-[11px] tabular-nums text-[var(--color-dim)]">{formatDuration(player.positionMs)}</span>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function ToggleRow({ label, hint, checked, onChange, disabled }: { label: string; hint: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/6 bg-black/20 px-3 py-2">
      <div className="min-w-0">
        <p className="text-[12px] font-medium text-white">{label}</p>
        <p className="text-[10px] leading-snug text-[var(--color-dim)]">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={clsx('relative h-5 w-9 shrink-0 rounded-full transition disabled:opacity-40', checked ? 'bg-violet-500' : 'bg-white/12')}
      >
        <span className={clsx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
      </button>
    </div>
  );
}
