'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import {
  ArrowLeft, ChevronDown, Download, GripVertical, Heart, ListMusic, Loader2, Lock, Pencil, Play, Plus,
  Search, Shuffle, Trash2, Upload, X, Globe2, Share2
} from 'lucide-react';
import type { PlaylistDetail, PlaylistTrackRecord } from '@melo/shared';
import clsx from 'clsx';
import { AppFrame, usePlayerContext } from '@/components/app-frame';
import { Artwork, Badge, EmptyState, ErrorState } from '@/components/ui';
import { toast } from '@/components/shell';
import { formatDuration, formatDurationShort, timeAgo } from '@/lib/format';

export function PlaylistDetailView({ initial }: { initial: PlaylistDetail }) {
  return (
    <AppFrame>
      <Body initial={initial} />
    </AppFrame>
  );
}

interface SearchTrack {
  identifier: string;
  title: string;
  author: string;
  durationMs: number;
  artworkUrl: string | null;
  uri: string | null;
  sourceName: string | null;
}

function Body({ initial }: { initial: PlaylistDetail }) {
  const player = usePlayerContext();
  const router = useRouter();
  const [playlist, setPlaylist] = useState<PlaylistDetail>(initial);
  const [editing, setEditing] = useState(false);
  const [meta, setMeta] = useState({ name: initial.name, description: initial.description ?? '', isPublic: initial.isPublic });
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchTrack[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const canEdit = playlist.isOwner || playlist.isCollaborative;
  const totalMs = useMemo(() => playlist.tracks.reduce((sum, t) => sum + t.durationMs, 0), [playlist.tracks]);

  const refresh = async () => {
    const response = await fetch(`/api/playlists/${playlist.id}`);
    if (response.ok) {
      const data = (await response.json()) as { playlist: PlaylistDetail };
      setPlaylist(data.playlist);
    }
  };

  const saveMeta = async () => {
    setBusy('meta');
    try {
      const response = await fetch(`/api/playlists/${playlist.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: meta.name.trim() || playlist.name,
          description: meta.description.trim() || null,
          isPublic: meta.isPublic
        })
      });
      const data = (await response.json()) as { playlist?: PlaylistDetail; error?: string };
      if (!response.ok) throw new Error(data.error ?? 'Update failed');
      toast('Playlist updated', 'success');
      setEditing(false);
      await refresh();
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const removeTrack = async (track: PlaylistTrackRecord) => {
    setBusy(track.id);
    try {
      const response = await fetch(`/api/playlists/${playlist.id}/tracks`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ trackId: track.id })
      });
      if (!response.ok) throw new Error('Could not remove that track');
      setPlaylist({ ...playlist, tracks: playlist.tracks.filter((t) => t.id !== track.id) });
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const moveTrack = async (from: number, to: number) => {
    if (from === to || to < 0 || to >= playlist.tracks.length) return;
    const track = playlist.tracks[from]!;
    const next = [...playlist.tracks];
    next.splice(from, 1);
    next.splice(to, 0, track);
    setPlaylist({ ...playlist, tracks: next });
    const response = await fetch(`/api/playlists/${playlist.id}/tracks`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ trackId: track.id, toIndex: to })
    });
    if (!response.ok) {
      toast('Reorder failed — restoring', 'error');
      await refresh();
    }
  };

  const searchTracks = async (value: string) => {
    setQuery(value);
    if (value.trim().length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const response = await fetch(`/api/search?q=${encodeURIComponent(value)}&guildId=${player.activeGuildId ?? ''}`);
      const data = (await response.json()) as { tracks?: SearchTrack[]; error?: string; offline?: boolean };
      if (!response.ok) throw new Error(data.error ?? 'Search failed');
      if (data.offline) throw new Error('Music service offline — start the bot to search.');
      setResults(data.tracks ?? []);
    } catch (error) {
      setSearchError((error as Error).message);
    } finally {
      setSearching(false);
    }
  };

  const addTrack = async (track: SearchTrack) => {
    const response = await fetch(`/api/playlists/${playlist.id}/tracks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        tracks: [
          {
            title: track.title,
            author: track.author,
            identifier: track.identifier,
            uri: track.uri,
            coverUrl: track.artworkUrl,
            durationMs: track.durationMs,
            sourceName: track.sourceName
          }
        ]
      })
    });
    const data = (await response.json()) as { added?: number; skipped?: number; playlist?: PlaylistDetail; error?: string };
    if (!response.ok) {
      toast(data.error ?? 'Could not add track', 'error');
      return;
    }
    if (data.playlist) setPlaylist(data.playlist);
    toast(data.skipped ? 'Already in this playlist' : `Added “${track.title}”`, data.skipped ? 'info' : 'success');
  };

  const playPlaylist = async (shuffle = false) => {
    if (!playlist.tracks.length) {
      toast('This playlist is empty', 'error');
      return;
    }
    const voiceChannelId = player.snapshot?.voiceChannelId;
    if (!voiceChannelId) {
      toast('Join a voice channel in Discord, run /join, then play from here.', 'error');
      return;
    }
    let tracks = playlist.tracks;
    if (shuffle) tracks = [...tracks].sort(() => Math.random() - 0.5);
    const result = await player.send('play-tracks', {
      tracks: tracks.map((t) => ({
        identifier: t.identifier,
        title: t.title,
        author: t.author,
        durationMs: t.durationMs,
        uri: t.uri,
        artworkUrl: t.coverUrl,
        sourceName: t.sourceName
      })),
      voiceChannelId
    });
    toast(result.message, result.ok ? 'success' : 'error');
  };

  return (
    <div className="animate-fade-up">
      <Link href="/playlists" className="mb-4 inline-flex items-center gap-1.5 text-[11px] text-[var(--color-muted)] hover:text-violet-300">
        <ArrowLeft size={12} /> All playlists
      </Link>

      <header className="relative overflow-hidden rounded-3xl border border-violet-400/15 bg-gradient-to-br from-violet-600/18 via-[#121018]/70 to-[#0a0a11] p-5 sm:p-6">
        <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-violet-500/20 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row">
          <div className="w-full max-w-[180px] shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={playlist.artworkUrl ?? '/artwork/playlist-default.svg'} alt="" className="aspect-square w-full rounded-2xl border border-white/10 object-cover shadow-[0_30px_80px_-30px_rgba(139,92,246,0.7)]" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={playlist.isPublic ? 'green' : 'neutral'}>
                {playlist.isPublic ? <Globe2 size={10} /> : <Lock size={10} />} {playlist.isPublic ? 'Public' : 'Private'}
              </Badge>
              {playlist.isCollaborative ? <Badge tone="blue">Collaborative</Badge> : null}
              {playlist.isOwner ? <Badge tone="violet">You own this</Badge> : null}
            </div>
            {editing ? (
              <div className="mt-3 space-y-2">
                <input value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} maxLength={100} className="input w-full text-lg font-bold" aria-label="Playlist name" />
                <textarea value={meta.description} onChange={(e) => setMeta({ ...meta, description: e.target.value })} maxLength={300} rows={2} className="input w-full resize-none text-xs" aria-label="Playlist description" />
                <label className="flex items-center gap-2 text-[11px] text-[var(--color-muted)]">
                  <input type="checkbox" checked={meta.isPublic} onChange={(e) => setMeta({ ...meta, isPublic: e.target.checked })} className="h-3.5 w-3.5 accent-violet-500" /> Public (anyone with the link can view)
                </label>
              </div>
            ) : (
              <>
                <h1 className="mt-2 text-pretty text-2xl font-bold leading-tight text-white sm:text-3xl">{playlist.name}</h1>
                <p className="mt-1 max-w-xl text-xs leading-relaxed text-[var(--color-muted)]">{playlist.description ?? 'No description yet.'}</p>
              </>
            )}
            <p className="mt-3 text-[11px] text-[var(--color-dim)]">
              {playlist.tracks.length} tracks · {formatDurationShort(totalMs)} · updated {timeAgo(playlist.updatedAt)}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary !py-1.5 text-xs" onClick={() => void playPlaylist(false)} disabled={!playlist.tracks.length}>
                <Play size={13} /> Play
              </button>
              <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => void playPlaylist(true)} disabled={!playlist.tracks.length}>
                <Shuffle size={13} /> Shuffle play
              </button>
              <button
                type="button"
                className="btn btn-ghost !py-1.5 text-xs"
                onClick={async () => {
                  const response = await fetch(`/api/playlists/${playlist.id}/tracks`, {
                    method: 'PUT',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ shuffle: true })
                  });
                  if (response.ok) {
                    const data = (await response.json()) as { playlist: PlaylistDetail };
                    setPlaylist(data.playlist);
                    toast('Order shuffled', 'success');
                  }
                }}
                disabled={!canEdit || playlist.tracks.length < 2}
              >
                <Shuffle size={13} /> Shuffle order
              </button>
              <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => window.open(`/api/playlists/transfer?id=${playlist.id}`, '_blank')}>
                <Download size={13} /> Export
              </button>
              <button
                type="button"
                className="btn btn-ghost !py-1.5 text-xs"
                onClick={async () => {
                  await navigator.clipboard.writeText(`${window.location.origin}/playlists/${playlist.id}`);
                  toast('Link copied — visible only to people who can access it', 'success');
                }}
              >
                <Share2 size={13} /> Copy link
              </button>
              {canEdit ? (
                editing ? (
                  <>
                    <button type="button" className="btn btn-primary !py-1.5 text-xs" onClick={() => void saveMeta()} disabled={busy === 'meta'}>
                      {busy === 'meta' ? <Loader2 size={12} className="spin" /> : null} Save
                    </button>
                    <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => setEditing(false)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => setEditing(true)}>
                    <Pencil size={13} /> Edit
                  </button>
                )
              ) : null}
            </div>
          </div>
        </div>
      </header>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.7fr_1fr]">
        <section className="glass p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
              <ListMusic size={15} className="text-violet-300" /> Tracks
            </h2>
            {canEdit ? (
              <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => setAdding((v) => !v)}>
                <Plus size={13} /> Add tracks
              </button>
            ) : null}
          </div>

          {adding && canEdit ? (
            <div className="mb-3 rounded-xl border border-violet-400/20 bg-violet-500/[0.05] p-3">
              <label className="flex items-center gap-2 rounded-lg border border-white/8 bg-black/30 px-2.5">
                <Search size={14} className="text-[var(--color-dim)]" />
                <input value={query} onChange={(e) => void searchTracks(e.target.value)} placeholder="Search YouTube, SoundCloud, Spotify metadata…" className="h-9 w-full bg-transparent text-xs text-white outline-none placeholder:text-[var(--color-dim)]" />
                {searching ? <Loader2 size={13} className="spin text-violet-300" /> : null}
                <button type="button" onClick={() => setAdding(false)} aria-label="Close">
                  <X size={13} className="text-[var(--color-dim)]" />
                </button>
              </label>
              {searchError ? <p className="mt-2 text-[11px] text-rose-300">{searchError}</p> : null}
              {results.length > 0 ? (
                <ul className="mt-2 max-h-64 space-y-0.5 overflow-y-auto">
                  {results.map((track) => (
                    <li key={`${track.sourceName}:${track.identifier}`} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-white/[0.04]">
                      <Artwork src={track.artworkUrl} alt={track.title} size={30} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] text-white">{track.title}</p>
                        <p className="truncate text-[10px] text-[var(--color-dim)]">{track.author}</p>
                      </div>
                      <span className="text-[10px] text-[var(--color-dim)]">{formatDuration(track.durationMs)}</span>
                      <button type="button" className="icon-btn !h-7 !w-7" onClick={() => void addTrack(track)} aria-label={`Add ${track.title}`}>
                        <Plus size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : query.length >= 2 && !searching && !searchError ? (
                <p className="mt-2 text-[11px] text-[var(--color-dim)]">No results. Try a different spelling or paste a direct link.</p>
              ) : null}
            </div>
          ) : null}

          {playlist.tracks.length === 0 ? (
            <EmptyState
              icon={<Upload size={22} />}
              title="This playlist is empty"
              description="Search above to add tracks, or import a MELO playlist file you exported earlier."
              action={
                canEdit ? (
                  <button type="button" className="btn btn-primary !text-xs" onClick={() => setAdding(true)}>
                    <Plus size={13} /> Add tracks
                  </button>
                ) : undefined
              }
            />
          ) : (
            <ul className="divide-y divide-white/5">
              {playlist.tracks.map((track, index) => (
                <li
                  key={track.id}
                  draggable={canEdit}
                  onDragStart={() => setDragIndex(index)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIndex !== null) void moveTrack(dragIndex, index);
                    setDragIndex(null);
                  }}
                  className={clsx('group flex items-center gap-2.5 py-2', dragIndex === index && 'opacity-50')}
                >
                  <span className="w-5 text-right text-[10px] tabular-nums text-[var(--color-dim)]">{index + 1}</span>
                  {canEdit ? <GripVertical size={13} className="cursor-grab text-[var(--color-dim)] opacity-0 transition group-hover:opacity-100" aria-hidden /> : null}
                  <Artwork src={track.coverUrl} alt={track.title} size={38} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-medium text-white">{track.title}</p>
                    <p className="truncate text-[10.5px] text-[var(--color-muted)]">
                      {track.author} · added {timeAgo(track.addedAt)}
                    </p>
                  </div>
                  <span className="text-[10px] tabular-nums text-[var(--color-dim)]">{formatDuration(track.durationMs)}</span>
                  <div className="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                    <button type="button" className="icon-btn !h-7 !w-7" onClick={() => void removeTrack(track)} disabled={!canEdit || busy === track.id} aria-label="Remove track">
                      {busy === track.id ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-4">
          <section className="glass p-5">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
              <Play size={14} className="text-violet-300" /> Playback target
            </h2>
            {player.snapshot ? (
              <div className="mt-2 space-y-1.5 text-[11px] text-[var(--color-muted)]">
                <p>
                  Server <span className="text-white">{player.snapshot.guildName}</span>
                </p>
                <p>
                  Voice <span className="text-white">{player.snapshot.voiceChannelName ?? 'not connected'}</span>
                </p>
                <p className="text-[10px] leading-relaxed text-[var(--color-dim)]">
                  Playlist playback enqueues every track through the same engine as Discord commands, so queue limits, duplicate
                  detection and fair rotation all still apply.
                </p>
              </div>
            ) : (
              <ErrorState description="No active session. Join a voice channel in Discord, run /join, then return here." />
            )}
          </section>

          <section className="glass p-5">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
              <Heart size={14} className="text-rose-300" /> Quick actions
            </h2>
            <div className="mt-2 space-y-1.5">
              {playlist.tracks.slice(0, 3).map((track) => (
                <button
                  key={`fav-${track.id}`}
                  type="button"
                  className="flex w-full items-center gap-2 rounded-lg border border-white/6 bg-black/20 px-2 py-1.5 text-left text-[11px] text-zinc-300 hover:border-violet-400/25"
                  onClick={async () => {
                    const response = await fetch('/api/favourites', {
                      method: 'POST',
                      headers: { 'content-type': 'application/json' },
                      body: JSON.stringify({
                        trackKey: `${track.sourceName}:${track.identifier}`,
                        title: track.title,
                        author: track.author,
                        identifier: track.identifier,
                        uri: track.uri,
                        coverUrl: track.coverUrl,
                        durationMs: track.durationMs,
                        sourceName: track.sourceName
                      })
                    });
                    toast(response.ok ? 'Saved to favourites' : 'Could not save', response.ok ? 'success' : 'error');
                  }}
                >
                  <Heart size={11} className="shrink-0 text-rose-400" />
                  <span className="truncate">Favourite “{track.title}”</span>
                </button>
              ))}
              {playlist.isOwner ? (
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-lg border border-rose-400/20 bg-rose-500/[0.06] px-2 py-1.5 text-left text-[11px] text-rose-300"
                  onClick={async () => {
                    if (!window.confirm(`Delete “${playlist.name}” permanently?`)) return;
                    const response = await fetch(`/api/playlists/${playlist.id}`, { method: 'DELETE' });
                    if (response.ok) {
                      toast('Playlist deleted', 'success');
                      router.push('/playlists');
                    } else {
                      toast('Delete failed', 'error');
                    }
                  }}
                >
                  <Trash2 size={11} /> Delete this playlist
                </button>
              ) : null}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
