'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  CalendarDays, ChevronLeft, ChevronRight, Clock, Heart, History as HistoryIcon, Search, Trash2, StickyNote,
  Download, Filter
} from 'lucide-react';
import type { HistoryRecord } from '@melo/shared';
import clsx from 'clsx';
import { AppFrame } from '@/components/app-frame';
import { Artwork, Badge, EmptyState, ErrorState, Skeleton, SuccessNote } from '@/components/ui';
import { toast } from '@/components/shell';
import { formatDuration, formatDurationShort, timeAgo } from '@/lib/format';

export function HistoryView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

const PAGE_SIZE = 15;

function Body() {
  const [items, setItems] = useState<HistoryRecord[] | null>(null);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [noteFor, setNoteFor] = useState<HistoryRecord | null>(null);
  const [noteText, setNoteText] = useState('');

  const load = useCallback(async () => {
    setError(null);
    try {
      const response = await fetch(`/api/history?page=${page}&pageSize=${PAGE_SIZE}${query ? `&q=${encodeURIComponent(query)}` : ''}`);
      if (response.status === 401) throw new Error('Sign in to see your listening history.');
      if (!response.ok) throw new Error('Could not load history');
      const data = (await response.json()) as { items: HistoryRecord[]; total: number };
      setItems(data.items);
      setTotal(data.total);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [page, query]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load]);

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const saveFavourite = async (entry: HistoryRecord) => {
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
  };

  const saveNote = async () => {
    if (!noteFor || noteText.trim().length < 1) return;
    const response = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        trackKey: `${noteFor.sourceName}:${noteFor.identifier}`,
        title: noteFor.title,
        author: noteFor.author,
        note: noteText.trim()
      })
    });
    toast(response.ok ? 'Note saved' : 'Could not save note', response.ok ? 'success' : 'error');
    if (response.ok) {
      setNoteFor(null);
      setNoteText('');
    }
  };

  const exportJson = () => {
    if (!items) return;
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), entries: items }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `melo-history-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast('History page exported', 'success');
  };

  return (
    <div className="animate-fade-up">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">History</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <HistoryIcon size={22} className="text-violet-300" /> Everything you played
          </h1>
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            {total > 0 ? `${total.toLocaleString()} plays recorded` : 'No plays recorded yet'} · synced with the bot's database
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={exportJson} disabled={!items?.length}>
            <Download size={13} /> Export page
          </button>
          <button
            type="button"
            className="btn btn-danger !py-1.5 text-xs"
            disabled={!total || clearing}
            onClick={async () => {
              if (!window.confirm('Delete your entire listening history? This cannot be undone.')) return;
              setClearing(true);
              const response = await fetch('/api/history?scope=all', { method: 'DELETE' });
              setClearing(false);
              if (response.ok) {
                toast('History cleared', 'success');
                setPage(0);
                void load();
              } else {
                toast('Could not clear history', 'error');
              }
            }}
          >
            <Trash2 size={13} /> Clear history
          </button>
        </div>
      </header>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex flex-1 items-center gap-2 rounded-xl border border-white/8 bg-black/25 px-3 sm:max-w-md">
          <Search size={14} className="text-[var(--color-dim)]" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Filter by title or artist"
            className="h-9 w-full bg-transparent text-xs text-white outline-none placeholder:text-[var(--color-dim)]"
          />
        </label>
        <Badge tone="neutral">
          <CalendarDays size={10} /> page {page + 1} of {pageCount}
        </Badge>
      </div>

      {error ? <ErrorState description={error} retry={<button type="button" className="btn btn-ghost !text-xs" onClick={() => void load()}>Retry</button>} /> : null}

      {items === null ? (
        <div className="space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Clock size={24} />}
          title={query ? 'No matches' : 'Nothing played yet'}
          description={query ? 'Try a different title or artist.' : 'MELO records a play when a track starts in one of your servers. Join a voice channel and play something.'}
          action={<Link href="/search" className="btn btn-primary !text-xs">Find music</Link>}
        />
      ) : (
        <>
          <ul className="glass divide-y divide-white/5 p-2">
            {items.map((entry) => (
              <li key={entry.id} className="group flex items-center gap-3 rounded-xl px-2 py-2">
                <Artwork src={entry.coverUrl} alt={entry.title} size={42} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-white">{entry.title}</p>
                  <p className="truncate text-[11px] text-[var(--color-muted)]">
                    {entry.author} · {entry.sourceName ?? 'source'}
                  </p>
                </div>
                <div className="hidden text-right sm:block">
                  <p className="text-[11px] tabular-nums text-zinc-300">{timeAgo(entry.playedAt)}</p>
                  <p className="text-[10px] tabular-nums text-[var(--color-dim)]">
                    {formatDurationShort(entry.playedMs)} / {formatDuration(entry.durationMs)}
                  </p>
                </div>
                <div className="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                  <button type="button" className="icon-btn !h-8 !w-8" onClick={() => void saveFavourite(entry)} aria-label="Favourite">
                    <Heart size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn !h-8 !w-8"
                    aria-label="Add note"
                    onClick={() => {
                      setNoteFor(entry);
                      setNoteText('');
                    }}
                  >
                    <StickyNote size={13} />
                  </button>
                </div>
                <span className={clsx('hidden w-14 shrink-0 text-center text-[9px] uppercase tracking-wider sm:block', entry.completed ? 'text-emerald-400' : 'text-amber-400')}>
                  {entry.completed ? 'played' : 'partial'}
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-3 flex items-center justify-between">
            <button type="button" className="btn btn-ghost !py-1.5 text-xs" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
              <ChevronLeft size={13} /> Newer
            </button>
            <span className="text-[10.5px] text-[var(--color-dim)]">
              showing {page * PAGE_SIZE + 1}–{Math.min(total, (page + 1) * PAGE_SIZE)} of {total}
            </span>
            <button type="button" className="btn btn-ghost !py-1.5 text-xs" disabled={page >= pageCount - 1} onClick={() => setPage((p) => p + 1)}>
              Older <ChevronRight size={13} />
            </button>
          </div>
        </>
      )}

      {noteFor ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/65 px-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="note-title">
          <div className="glass w-full max-w-md p-5">
              <h2 id="note-title" className="flex items-center gap-2 text-[15px] font-semibold text-white">
                <StickyNote size={15} className="text-violet-300" /> Note on “{noteFor.title}”
              </h2>
              <p className="mt-1 text-[11px] text-[var(--color-muted)]">Private to you. Notes appear in Discord with /note list and on the profile page.</p>
              <textarea
                autoFocus
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="Why this track matters…"
                className="input mt-3 w-full resize-none"
              />
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" className="btn btn-ghost !text-xs" onClick={() => setNoteFor(null)}>
                  Cancel
                </button>
                <button type="button" className="btn btn-primary !text-xs" onClick={() => void saveNote()}>
                  Save note
                </button>
              </div>
          </div>
        </div>
      ) : null}

      <div className="mt-4">
        <SuccessNote>
          History powers statistics, autoplay seeds and recommendations. Clearing it removes those signals too — the choice is yours.
        </SuccessNote>
      </div>
    </div>
  );
}
