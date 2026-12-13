'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download, Globe2, Heart, Library, Lock, Plus, Search, Sparkles, Trash2, Upload, Users, Wand2, X, FileJson
} from 'lucide-react';
import type { HistoryRecord, PlaylistRecord } from '@melo/shared';
import clsx from 'clsx';
import { AppFrame } from '@/components/app-frame';
import { Artwork, Badge, EmptyState, ErrorState, SectionTitle, Skeleton } from '@/components/ui';
import { toast } from '@/components/shell';
import { formatDurationShort } from '@/lib/format';

type Tab = 'mine' | 'public' | 'favourites';

export function PlaylistsView() {
  return (
    <AppFrame>
      <PlaylistsBody />
    </AppFrame>
  );
}

const FALLBACK_ART = '/artwork/playlist-default.svg';

function PlaylistsBody() {
  const [tab, setTab] = useState<Tab>('mine');
  const [playlists, setPlaylists] = useState<PlaylistRecord[] | null>(null);
  const [favourites, setFavourites] = useState<HistoryRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState({ name: '', description: '', isPublic: false });
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      if (tab === 'favourites') {
        const response = await fetch('/api/favourites');
        if (!response.ok) throw new Error('Could not load favourites');
        const data = (await response.json()) as { favourites: HistoryRecord[] };
        setFavourites(data.favourites);
        return;
      }
      const response = await fetch(`/api/playlists${tab === 'public' ? '?scope=public' : ''}${query ? `${tab === 'public' ? '&' : '?'}q=${encodeURIComponent(query)}` : ''}`);
      if (response.status === 401) throw new Error('Sign in with Discord to see playlists.');
      if (!response.ok) throw new Error('Could not load playlists');
      const data = (await response.json()) as { playlists: PlaylistRecord[] };
      setPlaylists(data.playlists);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [tab, query]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 220);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    setPlaylists(null);
    setFavourites(null);
  }, [tab]);

  const create = async () => {
    if (createForm.name.trim().length < 1) {
      toast('Give the playlist a name', 'error');
      return;
    }
    setCreating(true);
    try {
      const response = await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: createForm.name.trim(),
          description: createForm.description.trim() || null,
          isPublic: createForm.isPublic
        })
      });
      const data = (await response.json()) as { playlist?: PlaylistRecord; error?: string };
      if (!response.ok) throw new Error(data.error ?? 'Could not create playlist');
      toast(`“${data.playlist!.name}” created`, 'success');
      setCreateForm({ name: '', description: '', isPublic: false });
      await load();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setCreating(false);
    }
  };

  const remove = async (playlist: PlaylistRecord) => {
    if (!window.confirm(`Delete “${playlist.name}”? This cannot be undone.`)) return;
    const response = await fetch(`/api/playlists/${playlist.id}`, { method: 'DELETE' });
    if (!response.ok) {
      toast('Could not delete playlist', 'error');
      return;
    }
    toast('Playlist deleted', 'success');
    void load();
  };

  const importFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const response = await fetch('/api/playlists/transfer', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(parsed)
      });
      const data = (await response.json()) as { playlist?: PlaylistRecord; error?: string };
      if (!response.ok) throw new Error(data.error ?? 'Import failed');
      toast(`Imported ${data.playlist!.trackCount} tracks`, 'success');
      void load();
    } catch (err) {
      toast(`Import failed: ${(err as Error).message}`, 'error');
    }
  };

  const stats = {
    total: playlists?.length ?? 0,
    publicCount: playlists?.filter((p) => p.isPublic).length ?? 0,
    tracks: playlists?.reduce((sum, p) => sum + p.trackCount, 0) ?? 0
  };

  return (
    <div className="animate-fade-up">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Library</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">Playlists</h1>
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            Private by default. Only you can see “Mine” until you publish a playlist.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importFile(file);
              e.target.value = '';
            }}
          />
          <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => fileRef.current?.click()}>
            <Upload size={13} /> Import
          </button>
          <button type="button" className="btn btn-primary !py-1.5 text-xs" onClick={() => setCreating(true)}>
            <Plus size={13} /> New playlist
          </button>
        </div>
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-white/6 bg-black/25 p-1">
          {([
            ['mine', <Lock key="l" size={12} />, 'Mine'],
            ['public', <Globe2 key="g" size={12} />, 'Public'],
            ['favourites', <Heart key="h" size={12} />, 'Favourites']
          ] as const).map(([key, icon, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={clsx('flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition', tab === key ? 'bg-violet-500/20 text-white' : 'text-[var(--color-muted)] hover:text-white')}
            >
              {icon} {label}
            </button>
          ))}
        </div>
        {tab !== 'favourites' ? (
          <label className="relative ml-auto flex items-center gap-2 rounded-xl border border-white/8 bg-black/25 px-3">
            <Search size={14} className="text-[var(--color-dim)]" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter playlists" className="h-9 w-44 bg-transparent text-xs text-white outline-none placeholder:text-[var(--color-dim)]" />
            {query ? (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear filter">
                <X size={12} className="text-[var(--color-dim)]" />
              </button>
            ) : null}
          </label>
        ) : null}
      </div>

      {tab !== 'favourites' ? (
        <p className="mb-3 text-[11px] text-[var(--color-dim)]">
          {stats.total} playlists · {stats.publicCount} public · {stats.tracks} tracks total
        </p>
      ) : null}

      {error ? <ErrorState description={error} retry={<button type="button" className="btn btn-ghost !text-xs" onClick={() => void load()}>Retry</button>} /> : null}

      {tab === 'favourites' ? (
        favourites === null ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
        ) : favourites.length === 0 ? (
          <EmptyState
            icon={<Heart size={24} />}
            title="No favourites yet"
            description="Heart a track while it plays in the player bar, or use /favourite in Discord — it lands here instantly."
          />
        ) : (
          <ul className="glass divide-y divide-white/5 p-2">
            {favourites.map((track) => (
              <li key={`${track.identifier}-${track.playedAt}`} className="row-hover flex items-center gap-3 rounded-xl px-2 py-2">
                <Artwork src={track.coverUrl} alt={track.title} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-white">{track.title}</p>
                  <p className="truncate text-[11px] text-[var(--color-muted)]">{track.author}</p>
                </div>
                <span className="text-[11px] tabular-nums text-[var(--color-dim)]">{formatDurationShort(track.durationMs)}</span>
                <button
                  type="button"
                  className="icon-btn text-rose-300"
                  aria-label="Remove favourite"
                  onClick={async () => {
                    const response = await fetch(`/api/favourites?trackKey=${encodeURIComponent(`${track.sourceName}:${track.identifier}`)}`, { method: 'DELETE' });
                    if (response.ok) {
                      setFavourites((prev) => prev?.filter((item) => item.identifier !== track.identifier) ?? null);
                      toast('Removed from favourites', 'success');
                    }
                  }}
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        )
      ) : playlists === null ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-44" />)}
        </div>
      ) : playlists.length === 0 ? (
        <EmptyState
          icon={<Library size={24} />}
          title={tab === 'public' ? 'No public playlists yet' : 'Your library is empty'}
          description={
            tab === 'public'
              ? 'When someone publishes a playlist it appears here so you can preview and copy tracks.'
              : 'Create your first playlist, then add tracks from search or your listening history. Playlists can hold up to 1,000 tracks.'
          }
          action={
            tab === 'mine' ? (
              <button type="button" className="btn btn-primary !text-xs" onClick={() => setCreating(true)}>
                <Plus size={13} /> New playlist
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {playlists.map((playlist) => (
            <div key={playlist.id} className="glass card-hover group overflow-hidden">
              <Link href={`/playlists/${playlist.id}`} className="block">
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={playlist.artworkUrl ?? FALLBACK_ART} alt="" className="h-28 w-full object-cover opacity-80 transition group-hover:opacity-100" />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0c0c14] via-transparent" />
                  <div className="absolute bottom-2 left-3 right-3 flex items-end justify-between">
                    <div className="min-w-0">
                      <h3 className="truncate text-[14px] font-semibold text-white">{playlist.name}</h3>
                      <p className="truncate text-[11px] text-zinc-300/80">{playlist.description ?? 'No description'}</p>
                    </div>
                    {playlist.isPublic ? (
                      <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-300">
                        public
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-zinc-300">
                        private
                      </span>
                    )}
                  </div>
                </div>
              </Link>
              <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                <span className="text-[10.5px] text-[var(--color-dim)]">
                  {playlist.trackCount} tracks · {formatDurationShort(playlist.totalDurationMs)}
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    className="icon-btn !h-7 !w-7"
                    aria-label="Export playlist"
                    onClick={() => window.open(`/api/playlists/transfer?id=${playlist.id}`, '_blank')}
                  >
                    <Download size={12} />
                  </button>
                  {tab === 'mine' ? (
                    <button type="button" className="icon-btn !h-7 !w-7 text-rose-300" aria-label="Delete playlist" onClick={() => void remove(playlist)}>
                      <Trash2 size={12} />
                    </button>
                  ) : null}
                  <Link href={`/playlists/${playlist.id}`} className="btn btn-ghost !px-2.5 !py-1 text-[11px]">
                    Open
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {creating ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/65 px-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="create-playlist">
          <div className="glass w-full max-w-md p-5">
            <div className="flex items-start justify-between">
              <h2 id="create-playlist" className="flex items-center gap-2 text-[15px] font-semibold text-white">
                <Wand2 size={15} className="text-violet-300" /> New playlist
              </h2>
              <button type="button" className="icon-btn" onClick={() => setCreating(false)} aria-label="Close">
                <X size={15} />
              </button>
            </div>
            <form
              className="mt-4 space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                void create();
              }}
            >
              <label className="block">
                <span className="text-[11px] font-medium text-[var(--color-muted)]">Name</span>
                <input
                  autoFocus
                  value={createForm.name}
                  onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                  maxLength={100}
                  placeholder="Late night drive"
                  className="input mt-1 w-full"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-[var(--color-muted)]">Description (optional)</span>
                <textarea
                  value={createForm.description}
                  onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                  maxLength={300}
                  rows={2}
                  placeholder="What is this playlist for?"
                  className="input mt-1 w-full resize-none"
                />
              </label>
              <label className="flex items-start gap-2 rounded-xl border border-white/8 bg-black/25 p-2.5">
                <input type="checkbox" checked={createForm.isPublic} onChange={(e) => setCreateForm({ ...createForm, isPublic: e.target.checked })} className="mt-0.5 h-3.5 w-3.5 accent-violet-500" />
                <span className="text-[11px] leading-relaxed text-[var(--color-muted)]">
                  Make this playlist <strong className="text-white">public</strong> so other MELO users can see and copy it. You can change this anytime.
                </span>
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" className="btn btn-ghost !text-xs" onClick={() => setCreating(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary !text-xs" disabled={creating}>
                  {creating ? 'Creating…' : 'Create playlist'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <section className="glass mt-5 p-5">
        <SectionTitle
          icon={<Sparkles size={15} className="text-violet-300" />}
          title="How MELO keeps your library private"
          subtitle="The storage model, not just the UI."
        />
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { icon: <Lock size={15} />, title: 'Owner-only default', text: 'New playlists are private. The API filters by owner before it ever returns rows.' },
            { icon: <Users size={15} />, title: 'Explicit sharing', text: 'Publishing sets is_public; collaborators need an entry in playlist_collaborators.' },
            { icon: <FileJson size={15} />, title: 'Yours to leave with', text: 'Export any playlist as a JSON document you can re-import later — no lock-in.' }
          ].map((item) => (
            <div key={item.title} className="rounded-xl border border-white/6 bg-black/20 p-3">
              <span className="text-violet-300">{item.icon}</span>
              <p className="mt-1.5 text-[12px] font-medium text-white">{item.title}</p>
              <p className="mt-0.5 text-[10.5px] leading-relaxed text-[var(--color-dim)]">{item.text}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
