'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  ArrowDownUp, Check, Crown, Gauge, Layers, ListMusic, Loader2, ShieldCheck, Sparkles, Timer, TrendingUp, Users, Wand2, Zap
} from 'lucide-react';
import { roundRobinOrder } from '@melo/shared';
import clsx from 'clsx';
import { AppFrame, usePlayerContext } from '@/components/app-frame';
import { Artwork, Badge, Card, EmptyState, SectionTitle, SparkleHint, StatTile } from '@/components/ui';
import { GuildSwitcher, toast } from '@/components/shell';
import { formatDuration, formatDurationShort } from '@/lib/format';

/**
 * Smart Queue screen.
 *
 * Shows what the queue engine is actually doing: fairness rotation by requester
 * (windowed quota), duplicate detection, DJ mode and autoplay. The "fairness
 * preview" recomputes the ordering from the current snapshot using the same
 * shared helper the bot consumes, so it is a real projection — not decorative.
 */
export function SmartQueueView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

function Body() {
  const player = usePlayerContext();
  const snapshot = player.snapshot;
  const [injectQuery, setInjectQuery] = useState('');
  const [injecting, setInjecting] = useState(false);

  const queue = snapshot?.queue ?? [];
  const requesters = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number; durationMs: number }>();
    for (const track of queue) {
      const id = track.requester?.id ?? 'autoplay';
      const entry = map.get(id) ?? { id, name: track.requester?.username ?? 'AutoPlay', count: 0, durationMs: 0 };
      entry.count += 1;
      entry.durationMs += track.info.durationMs || 0;
      map.set(id, entry);
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [queue]);

  // Real projection using the same pure helper the bot uses for fairness.
  const projected = useMemo(() => {
    if (!queue.length) return null;
    const ordered = roundRobinOrder(queue);
    return ordered.map((track, index) => ({
      index: queue.findIndex((t) => t.key === track.key && t.addedAt === track.addedAt),
      shifted: queue[index]?.key !== track.key,
      track
    }));
  }, [queue]);

  const duplicates = useMemo(() => {
    const found: Array<[string, number]> = [];
    const seen = new Set<string>();
    for (const track of queue) {
      if (seen.has(track.key)) continue;
      seen.add(track.key);
      const count = queue.filter((t) => t.key === track.key).length;
      if (count > 1) found.push([track.key, count]);
    }
    return found;
  }, [queue]);

  const dominant = requesters[0];
  const imbalance = dominant && queue.length > 3 ? dominant.count / queue.length : 0;

  const inject = async () => {
    const voiceChannelId = snapshot?.voiceChannelId;
    if (!voiceChannelId) {
      toast('Join a voice channel in Discord first.', 'error');
      return;
    }
    if (injectQuery.trim().length < 2) return;
    setInjecting(true);
    try {
      const result = await player.send('play-query', { query: injectQuery.trim(), voiceChannelId });
      toast(result.message, result.ok ? 'success' : 'error');
      if (result.ok) setInjectQuery('');
    } finally {
      setInjecting(false);
    }
  };

  return (
    <div className="animate-fade-up">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Queue engine</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <Wand2 size={22} className="text-violet-300" /> Smart queue
          </h1>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-[var(--color-muted)]">
            Fairness, dedupe, DJ gates and autoplay — see the rules MELO applies and the current distribution before it reorders anything.
          </p>
        </div>
        <GuildSwitcher guilds={player.guilds} activeId={player.activeGuildId} onChange={player.setActiveGuild} loading={player.guildsLoading} />
      </header>

      <section className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Queued" value={String(queue.length)} hint={`${requesters.length} requesters`} icon={<ListMusic size={17} />} accent />
        <StatTile label="Dominant requester" value={dominant?.name ?? '—'} hint={dominant ? `${dominant.count} tracks · ${Math.round(imbalance * 100)}% of queue` : 'queue empty'} icon={<Users size={17} />} />
        <StatTile label="Duplicates" value={String(duplicates.length)} hint={duplicates.length ? 'auto-blocked on add' : 'none detected'} icon={<Layers size={17} />} />
        <StatTile label="Autoplay" value={snapshot?.autoplay ? 'on' : 'off'} hint={snapshot?.djMode ? 'DJ mode on' : 'open queue'} icon={<Zap size={17} />} />
      </section>

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <div className="space-y-4">
          <Card className="!p-4">
            <SectionTitle
              title="Requester distribution"
              subtitle="Fair rotation gives every requester a turn before a repeat."
              icon={<Users size={15} className="text-violet-300" />}
              action={imbalance > 0.5 ? <Badge tone="yellow">imbalanced</Badge> : <Badge tone="green">balanced</Badge>}
            />
            {requesters.length === 0 ? (
              <EmptyState icon={<ListMusic size={20} />} title="Nothing queued" description="Queue a few tracks from different accounts to see the fairness engine work." />
            ) : (
              <ul className="space-y-2">
                {requesters.map((requester) => (
                  <li key={requester.id} className="flex items-center gap-2.5">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-violet-500/12 text-[10px] font-bold text-violet-200">
                      {requester.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate text-[11.5px] text-white">
                          {requester.name}
                          {requester.id === 'autoplay' ? <span className="ml-1 text-[9px] text-[var(--color-dim)]">(system)</span> : null}
                        </p>
                        <p className="shrink-0 text-[10px] tabular-nums text-[var(--color-dim)]">
                          {requester.count} · {formatDurationShort(requester.durationMs)}
                        </p>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/6">
                        <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-300" style={{ width: `${(requester.count / Math.max(1, queue.length)) * 100}%` }} />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="!p-4">
            <SectionTitle
              title="Fair-rotation projection"
              subtitle="What the queue looks like after the fairness pass (2-track window)."
              icon={<ArrowDownUp size={15} className="text-violet-300" />}
            />
            {!projected || !queue.length ? (
              <p className="text-[10.5px] text-[var(--color-dim)]">Add at least two tracks from different requesters to preview rotation.</p>
            ) : (
              <>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {projected.slice(0, 8).map((entry, index) => {
                    const track = entry.track;
                    if (!track) return null;
                    return (
                      <div key={`${track.key}-${index}`} className="flex items-center gap-2 rounded-lg border border-white/5 bg-black/20 p-1.5">
                        <span className="w-4 text-right text-[9px] tabular-nums text-[var(--color-dim)]">{index + 1}</span>
                        <Artwork src={track.info.artworkUrl} alt={track.info.title} size={26} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[10.5px] text-white">{track.info.title}</p>
                          <p className="truncate text-[9px] text-[var(--color-dim)]">{track.requester?.username ?? 'AutoPlay'}</p>
                        </div>
                        {entry.shifted ? <Badge tone="violet">moved</Badge> : null}
                      </div>
                    );
                  })}
                </div>
                <p className="mt-2 text-[9.5px] leading-relaxed text-[var(--color-dim)]">
                  Projection only — the engine applies rotation at insert time when fair queue is enabled for this server. Toggle it in
                  server settings.
                </p>
              </>
            )}
          </Card>

          <Card className="!p-4">
            <SectionTitle title="Duplicate detection" subtitle="Same source + identifier = blocked at insert." icon={<ShieldCheck size={15} className="text-violet-300" />} />
            {duplicates.length === 0 ? (
              <p className="flex items-center gap-1.5 text-[10.5px] text-emerald-300">
                <Check size={12} /> No duplicate identities in the current queue.
              </p>
            ) : (
              <ul className="space-y-1">
                {duplicates.map(([key, count]) => (
                  <li key={key} className="rounded-lg border border-amber-400/20 bg-amber-500/[0.06] px-2 py-1.5 text-[10.5px] text-amber-200">
                    {key} × {count}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-[9.5px] leading-relaxed text-[var(--color-dim)]">
              The engine compares the normalised <code>source:identifier</code> key. Different sources of the same song are allowed on purpose —
              MELO tells you where the duplicate was found.
            </p>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="!p-4">
            <SectionTitle title="Queue rules" subtitle="Enforced by the engine, not the UI." icon={<Gauge size={15} className="text-violet-300" />} />
            <ul className="space-y-1.5 text-[10.5px] leading-relaxed text-[var(--color-muted)]">
              {[
                ['Hard limit', 'Queue refuses new tracks past the server limit (default 500, premium 2,000).'],
                ['Vote skip', 'Ratio configurable per server; DJs bypass the vote.'],
                ['DJ mode', 'Only DJ roles and the original requester can skip/remove.'],
                ['Autoplay', 'Adds recommendations from your own listening seeds — never random filler.'],
                ['Long tracks', 'Tracks over 20 minutes warn before queueing.'],
                ['Idle leave', 'Empty voice channels are cleaned up on a timer.']
              ].map(([title, detail]) => (
                <li key={title} className="flex items-start gap-2 rounded-lg border border-white/5 bg-black/20 p-2">
                  <Crown size={11} className="mt-0.5 shrink-0 text-amber-300" />
                  <span>
                    <strong className="text-white">{title}</strong> — {detail}
                  </span>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="!p-4">
            <SectionTitle title="Quick inject" subtitle="Add a track without leaving this page." icon={<TrendingUp size={15} className="text-violet-300" />} />
            <div className="flex gap-1.5">
              <input
                value={injectQuery}
                onChange={(e) => setInjectQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void inject()}
                placeholder="Song title or link"
                className="input flex-1"
                aria-label="Track to queue"
              />
              <button type="button" className="btn btn-primary !px-3 !py-2 text-xs" onClick={() => void inject()} disabled={injecting || injectQuery.trim().length < 2}>
                {injecting ? <Loader2 size={12} className="spin" /> : <Zap size={12} />}
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                className={clsx('btn !py-1.5 text-[11px]', snapshot?.autoplay ? 'btn-primary' : 'btn-ghost')}
                onClick={() => void player.send('autoplay', { enabled: !snapshot?.autoplay }).then((r) => toast(r.message, r.ok ? 'success' : 'error'))}
                disabled={!snapshot}
              >
                Autoplay {snapshot?.autoplay ? 'on' : 'off'}
              </button>
              <button
                type="button"
                className={clsx('btn !py-1.5 text-[11px]', snapshot?.djMode ? 'btn-primary' : 'btn-ghost')}
                onClick={() => void player.send('dj-mode', { enabled: !snapshot?.djMode }).then((r) => toast(r.message, r.ok ? 'success' : 'error'))}
                disabled={!snapshot}
              >
                DJ mode {snapshot?.djMode ? 'on' : 'off'}
              </button>
              <button type="button" className="btn btn-ghost !py-1.5 text-[11px]" onClick={() => void player.send('shuffle')} disabled={queue.length < 2}>
                Shuffle
              </button>
            </div>
          </Card>

          <Card className="!p-4">
            <SectionTitle title="Queue snapshot" subtitle="Current totals." icon={<Timer size={15} className="text-violet-300" />} />
            <div className="space-y-1 text-[10.5px]">
              <p className="flex justify-between border-b border-white/5 pb-1">
                <span className="text-[var(--color-dim)]">Current track</span>
                <span className="max-w-[160px] truncate text-zinc-200">{snapshot?.current?.info.title ?? '—'}</span>
              </p>
              <p className="flex justify-between border-b border-white/5 pb-1">
                <span className="text-[var(--color-dim)]">Runtime</span>
                <span className="text-zinc-200">{formatDurationShort(queue.reduce((s, t) => s + (t.info.durationMs || 0), 0))}</span>
              </p>
              <p className="flex justify-between border-b border-white/5 pb-1">
                <span className="text-[var(--color-dim)]">Elapsed</span>
                <span className="text-zinc-200">{formatDuration(player.positionMs)}</span>
              </p>
              <p className="flex justify-between">
                <span className="text-[var(--color-dim)]">Repeat</span>
                <span className="text-zinc-200">{snapshot?.repeat ?? 'off'}</span>
              </p>
            </div>
            <div className="mt-2">
              <SparkleHint>
                Fairness ordering is applied as tracks arrive. If someone floods the queue, later tracks from that requester are pushed behind
                others — nothing is silently deleted.
              </SparkleHint>
            </div>
            <Link href="/queue" className="btn btn-ghost mt-2 w-full !py-1.5 text-[11px]">
              Open full queue manager
            </Link>
          </Card>
        </div>
      </div>
    </div>
  );
}
