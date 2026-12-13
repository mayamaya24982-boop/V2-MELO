'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Bookmark, BookmarkX, Calendar, Check, Clock, Crown, Heart, LogOut, Music2, Pencil, Save, StickyNote,
  Trash2, User, Volume2, Wand2
} from 'lucide-react';
import type { BookmarkRecord, StatsOverview, TrackNoteRecord } from '@melo/shared';
import clsx from 'clsx';
import { AppFrame } from '@/components/app-frame';
import { Badge, Card, EmptyState, SectionTitle, SparkleHint, StatTile } from '@/components/ui';
import { toast } from '@/components/shell';
import { formatDuration, formatDurationShort, timeAgo } from '@/lib/format';

interface ProfileProps {
  session: { id: string; username: string; displayName: string; avatar: string | null; isPremium: boolean };
  memberSince: number | null;
  prefs: { defaultVolume: number; autoplay: boolean; filterPresetId: string | null; theme: string } | null;
  stats: StatsOverview | null;
  notes: TrackNoteRecord[];
  bookmarks: BookmarkRecord[];
  savedQueueCount: number;
  favouriteCount: number;
}

export function ProfileView(props: ProfileProps) {
  return (
    <AppFrame>
      <Body {...props} />
    </AppFrame>
  );
}

function Body({ session, memberSince, prefs, stats, notes, bookmarks: initialBookmarks, savedQueueCount, favouriteCount }: ProfileProps) {
  const [preferences, setPreferences] = useState(prefs ?? { defaultVolume: 80, autoplay: false, filterPresetId: null, theme: 'dark' });
  const [saving, setSaving] = useState(false);
  const [bookmarks, setBookmarks] = useState(initialBookmarks);
  const [editingNote, setEditingNote] = useState<TrackNoteRecord | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteList, setNoteList] = useState(notes);

  const savePrefs = async () => {
    setSaving(true);
    try {
      const response = await fetch('/api/prefs', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          defaultVolume: preferences.defaultVolume,
          autoplay: preferences.autoplay,
          filterPresetId: preferences.filterPresetId
        })
      });
      if (!response.ok) throw new Error('Could not save preferences');
      toast('Preferences saved', 'success');
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveNote = async () => {
    if (!editingNote) return;
    const response = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ trackKey: editingNote.trackKey, title: editingNote.title, author: editingNote.author, note: noteDraft })
    });
    if (response.ok) {
      const data = (await response.json()) as { note: TrackNoteRecord };
      setNoteList((prev) => [data.note, ...prev.filter((n) => n.trackKey !== data.note.trackKey)]);
      setEditingNote(null);
      toast('Note saved', 'success');
    } else {
      toast('Could not save note', 'error');
    }
  };

  const deleteNote = async (note: TrackNoteRecord) => {
    const response = await fetch(`/api/notes?trackKey=${encodeURIComponent(note.trackKey)}`, { method: 'DELETE' });
    if (response.ok) {
      setNoteList((prev) => prev.filter((n) => n.trackKey !== note.trackKey));
      toast('Note removed', 'success');
    }
  };

  const deleteBookmark = async (bookmark: BookmarkRecord) => {
    const response = await fetch(`/api/bookmarks?id=${bookmark.id}`, { method: 'DELETE' });
    if (response.ok) {
      setBookmarks((prev) => prev.filter((b) => b.id !== bookmark.id));
      toast('Bookmark removed', 'success');
    }
  };

  return (
    <div className="animate-fade-up">
      <header className="mb-4">
        <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Profile</p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
          <User size={22} className="text-violet-300" /> {session.displayName}
        </h1>
      </header>

      <section className="mb-4 flex flex-wrap items-center gap-4 rounded-3xl border border-violet-400/15 bg-gradient-to-br from-violet-600/12 via-[#101018] to-[#0a0a11] p-5">
        <div className="relative">
          {session.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={session.avatar} alt={session.displayName} className="h-20 w-20 rounded-2xl border border-violet-400/30 object-cover" />
          ) : (
            <div className="grid h-20 w-20 place-items-center rounded-2xl border border-violet-400/25 bg-violet-500/15 text-2xl font-bold text-violet-200">
              {session.displayName.slice(0, 1).toUpperCase()}
            </div>
          )}
          <span className="absolute -bottom-1 -right-1 grid h-6 w-6 place-items-center rounded-full border-2 border-[#0a0a11] brand-gradient text-[10px] font-bold text-[#0b0b12]">M</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="text-xl font-bold text-white">{session.displayName}</h2>
            {session.isPremium ? (
              <Badge tone="yellow">
                <Crown size={10} /> Premium
              </Badge>
            ) : (
              <Badge tone="neutral">Free</Badge>
            )}
          </div>
          <p className="mt-0.5 text-[11.5px] text-[var(--color-muted)]">@{session.username}</p>
          <p className="mt-1 flex items-center gap-1.5 text-[10.5px] text-[var(--color-dim)]">
            <Calendar size={10} /> member since {memberSince ? new Date(memberSince).toLocaleDateString() : 'today'} · id {session.id}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/premium" className="btn btn-ghost !py-1.5 text-xs">
            <Crown size={13} /> Premium
          </Link>
          <form action="/api/auth/logout" method="post">
            <button type="submit" className="btn btn-ghost !py-1.5 text-xs text-rose-300">
              <LogOut size={13} /> Sign out
            </button>
          </form>
        </div>
      </section>

      <section className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Listening" value={formatDurationShort(stats?.totalListeningMs ?? 0)} hint="all time" icon={<Clock size={17} />} accent />
        <StatTile label="Favourites" value={String(favouriteCount)} hint="saved tracks" icon={<Heart size={17} />} />
        <StatTile label="Notes" value={String(noteList.length)} hint="track annotations" icon={<StickyNote size={17} />} />
        <StatTile label="Saved queues" value={String(savedQueueCount)} hint="session memory" icon={<Save size={17} />} />
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="!p-4">
          <SectionTitle title="Playback preferences" subtitle="Applied by the bot when you start a session." icon={<Volume2 size={15} className="text-violet-300" />} />
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--color-muted)]">Default volume</span>
                <span className="font-mono text-zinc-200">{preferences.defaultVolume}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={150}
                step={5}
                value={preferences.defaultVolume}
                onChange={(e) => setPreferences({ ...preferences, defaultVolume: Number(e.target.value) })}
                className="melo-range mt-1.5"
                style={{ ['--fill' as string]: `${((preferences.defaultVolume - 10) / 140) * 100}%` }}
                aria-label="Default volume"
              />
            </div>
            <label className="flex items-center justify-between rounded-xl border border-white/6 bg-black/20 px-3 py-2">
              <span>
                <span className="block text-[12px] font-medium text-white">Autoplay</span>
                <span className="block text-[10px] text-[var(--color-dim)]">continue with recommendations when the queue empties</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={preferences.autoplay}
                aria-label="Autoplay"
                onClick={() => setPreferences({ ...preferences, autoplay: !preferences.autoplay })}
                className={clsx('relative h-5 w-9 shrink-0 rounded-full transition', preferences.autoplay ? 'bg-violet-500' : 'bg-white/12')}
              >
                <span className={clsx('absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all', preferences.autoplay ? 'left-[18px]' : 'left-0.5')} />
              </button>
            </label>
            <div className="rounded-xl border border-white/6 bg-black/20 px-3 py-2">
              <p className="text-[12px] font-medium text-white">Favourite preset</p>
              <p className="text-[10px] text-[var(--color-dim)]">pre-selected on the equalizer page</p>
              <input
                value={preferences.filterPresetId ?? ''}
                onChange={(e) => setPreferences({ ...preferences, filterPresetId: e.target.value || null })}
                placeholder="e.g. bass-boost, warm-lofi"
                className="input mt-1.5 w-full !py-1.5 text-[11px]"
              />
            </div>
            <button type="button" className="btn btn-primary w-full !py-2 text-xs" onClick={() => void savePrefs()} disabled={saving}>
              <Check size={12} /> {saving ? 'Saving…' : 'Save preferences'}
            </button>
          </div>
        </Card>

        <Card className="!p-4">
          <SectionTitle title="Track notes" subtitle="Private annotations attached to songs." icon={<StickyNote size={15} className="text-violet-300" />} />
          {noteList.length === 0 ? (
            <EmptyState icon={<StickyNote size={20} />} title="No notes yet" description="Add notes from your history page or with /note add in Discord. They show up here." />
          ) : (
            <ul className="space-y-1.5">
              {noteList.map((note) => (
                <li key={note.id} className="rounded-xl border border-white/6 bg-black/20 p-2.5">
                  {editingNote?.trackKey === note.trackKey ? (
                    <>
                      <textarea value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} rows={3} className="input w-full resize-none text-[11px]" />
                      <div className="mt-1.5 flex justify-end gap-1.5">
                        <button type="button" className="btn btn-ghost !px-2 !py-1 text-[10px]" onClick={() => setEditingNote(null)}>
                          Cancel
                        </button>
                        <button type="button" className="btn btn-primary !px-2 !py-1 text-[10px]" onClick={() => void saveNote()}>
                          Save
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[11.5px] font-medium text-white">{note.title}</p>
                          <p className="truncate text-[9.5px] text-[var(--color-dim)]">{note.author} · {timeAgo(note.updatedAt)}</p>
                        </div>
                        <div className="flex gap-0.5">
                          <button
                            type="button"
                            className="icon-btn !h-6 !w-6"
                            aria-label="Edit note"
                            onClick={() => {
                              setEditingNote(note);
                              setNoteDraft(note.note);
                            }}
                          >
                            <Pencil size={11} />
                          </button>
                          <button type="button" className="icon-btn !h-6 !w-6 text-rose-300" aria-label="Delete note" onClick={() => void deleteNote(note)}>
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-zinc-300">{note.note}</p>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="!p-4">
          <SectionTitle title="Bookmarks" subtitle="Saved positions inside tracks." icon={<Bookmark size={15} className="text-violet-300" />} />
          {bookmarks.length === 0 ? (
            <EmptyState icon={<Bookmark size={20} />} title="No bookmarks" description="Use /bookmark while a track plays to pin a moment — great for long mixes and DJ sets." />
          ) : (
            <ul className="space-y-1.5">
              {bookmarks.map((bookmark) => (
                <li key={bookmark.id} className="flex items-center gap-2 rounded-xl border border-white/6 bg-black/20 p-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11.5px] text-white">{bookmark.title}</p>
                    <p className="truncate text-[9.5px] text-[var(--color-dim)]">
                      {bookmark.author} · at {formatDuration(bookmark.positionMs)}
                      {bookmark.note ? ` — ${bookmark.note}` : ''}
                    </p>
                  </div>
                  <button type="button" className="icon-btn !h-7 !w-7 text-rose-300" onClick={() => void deleteBookmark(bookmark)} aria-label="Delete bookmark">
                    <BookmarkX size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="!p-4">
          <SectionTitle title="Data & privacy" subtitle="What MELO stores about you." icon={<Music2 size={15} className="text-violet-300" />} />
          <ul className="space-y-1.5 text-[10.5px] leading-relaxed text-[var(--color-muted)]">
            <li className="rounded-lg border border-white/5 bg-black/20 p-2">
              <strong className="text-white">Stored:</strong> Discord id, display name, avatar hash, playlists, favourites, history, notes, bookmarks, presets and dashboard session records.
            </li>
            <li className="rounded-lg border border-white/5 bg-black/20 p-2">
              <strong className="text-white">Never stored:</strong> message content, DM content, voice audio, Discord OAuth tokens (only the profile snapshot is kept) or payment details.
            </li>
            <li className="rounded-lg border border-white/5 bg-black/20 p-2">
              <strong className="text-white">Your controls:</strong> clear history, delete playlists or notes, and sign out to revoke every dashboard session.
            </li>
          </ul>
          <div className="mt-3 flex gap-2">
            <Link href="/history" className="btn btn-ghost flex-1 !py-1.5 text-[11px]">
              Manage history
            </Link>
            <Link href="/support" className="btn btn-ghost flex-1 !py-1.5 text-[11px]">
              Request deletion
            </Link>
          </div>
          <div className="mt-3">
            <SparkleHint>Premium is granted per account by an administrator — MELO never sells features through dark patterns.</SparkleHint>
          </div>
        </Card>
      </div>
    </div>
  );
}
