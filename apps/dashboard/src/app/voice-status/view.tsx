'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, Check, Eye, Info, Loader2, Mic2, Radio, RefreshCw, ShieldAlert, Sparkles, Trash2, Volume2, WifiOff
} from 'lucide-react';
import clsx from 'clsx';
import { AppFrame, usePlayerContext } from '@/components/app-frame';
import { Badge, Card, EmptyState, SectionTitle, SparkleHint, Skeleton } from '@/components/ui';
import { GuildSwitcher, toast } from '@/components/shell';

/**
 * Voice channel status screen.
 *
 * Explains and controls the text under a voice channel's name. This is the only
 * externally visible "now playing" surface Discord allows a bot to write, and
 * it requires MANAGE_CHANNEL. The page reports the real API outcome instead of
 * claiming success.
 */

interface StatusState {
  channelId: string;
  text: string;
  updatedAt: number;
  error: string | null;
}

export function VoiceStatusView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

function Body() {
  const player = usePlayerContext();
  const snapshot = player.snapshot;
  const [state, setState] = useState<StatusState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [history, setHistory] = useState<StatusState[]>([]);

  const call = async (action: 'apply' | 'refresh' | 'clear') => {
    if (!player.activeGuildId) {
      toast('Select a server first', 'error');
      return;
    }
    setBusy(action);
    try {
      const response = await fetch('/api/voice-status', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ guildId: player.activeGuildId, action, channelId: snapshot?.voiceChannelId ?? undefined })
      });
      const data = (await response.json()) as { ok?: boolean; state?: StatusState; error?: string };
      if (!response.ok) throw new Error(data.error ?? 'Status update failed');
      if (data.state) {
        setState(data.state);
        setHistory((prev) => [data.state!, ...prev.filter((s) => s.text !== data.state!.text)].slice(0, 6));
        if (data.state.error) {
          toast(`Discord refused the update: ${data.state.error}`, 'error');
        } else {
          toast(action === 'clear' ? 'Channel status cleared' : 'Channel status updated', 'success');
        }
      }
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  // show the live-derived preview so the page is useful before any API call
  const preview = snapshot?.current
    ? `${snapshot.paused ? '⏸' : '🎵'} ${snapshot.current.info.title} — ${snapshot.current.info.author}`
    : '';

  if (player.guildsLoading) return <Skeleton className="h-72" />;

  return (
    <div className="animate-fade-up">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Presence</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <Radio size={22} className="text-violet-300" /> Voice channel status
          </h1>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-[var(--color-muted)]">
            The line under a voice channel name. MELO writes it with its own permissions — it never touches your personal Discord activity.
          </p>
        </div>
        <GuildSwitcher guilds={player.guilds} activeId={player.activeGuildId} onChange={player.setActiveGuild} />
      </header>

      {!player.bridgeOnline ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-500/[0.07] px-3 py-2.5 text-[11px] text-amber-200">
          <WifiOff size={14} className="mt-0.5 shrink-0" /> The bridge is offline — status writes need the bot worker running.
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          {/* Discord-like channel mock */}
          <Card className="!p-4">
            <SectionTitle title="What listeners see" subtitle="Rendered the way Discord shows a voice channel." icon={<Eye size={15} className="text-violet-300" />} />
            <div className="rounded-2xl border border-white/6 bg-[#0e0e17] p-3">
              <div className="flex items-center gap-2 rounded-lg bg-white/[0.04] px-2.5 py-2">
                <Volume2 size={16} className="shrink-0 text-zinc-400" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-zinc-100">{snapshot?.voiceChannelName ?? 'Voice channel'}</p>
                  <p className={clsx('truncate text-[11px]', state?.error ? 'text-rose-300' : 'text-zinc-400')}>
                    {state?.text || (state?.error ? 'status update refused' : preview || 'no status set')}
                  </p>
                </div>
                {snapshot?.current ? <Badge tone="green">live</Badge> : <Badge tone="neutral">idle</Badge>}
              </div>
              <p className="mt-2 flex items-center gap-1.5 text-[9.5px] text-[var(--color-dim)]">
                <Info size={10} /> This is an illustration of Discord's UI, not an embedded Discord client.
              </p>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <button type="button" className="btn btn-primary !py-1.5 text-xs" onClick={() => void call('apply')} disabled={busy !== null || !snapshot?.current}>
                {busy === 'apply' ? <Loader2 size={12} className="spin" /> : <Check size={12} />} Apply current track
              </button>
              <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => void call('refresh')} disabled={busy !== null}>
                {busy === 'refresh' ? <Loader2 size={12} className="spin" /> : <RefreshCw size={12} />} Force refresh
              </button>
              <button type="button" className="btn btn-ghost !py-1.5 text-xs text-rose-300" onClick={() => void call('clear')} disabled={busy !== null}>
                {busy === 'clear' ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />} Clear
              </button>
            </div>
          </Card>

          <Card className="!p-4">
            <SectionTitle title="Permission requirements" subtitle="Why an update can fail." icon={<ShieldAlert size={15} className="text-amber-300" />} />
            <div className="space-y-1.5 text-[10.5px] leading-relaxed">
              <div className="flex items-start gap-2 rounded-lg border border-white/5 bg-black/20 p-2">
                <Check size={12} className="mt-0.5 shrink-0 text-emerald-400" />
                <span className="text-[var(--color-muted)]">
                  <strong className="text-white">Manage Channel</strong> — required to set a voice channel status. Grant it to the MELO role in the
                  voice channel or category.
                </span>
              </div>
              <div className="flex items-start gap-2 rounded-lg border border-white/5 bg-black/20 p-2">
                <AlertTriangle size={12} className="mt-0.5 shrink-0 text-amber-300" />
                <span className="text-[var(--color-muted)]">
                  <strong className="text-white">Rate limits</strong> — Discord allows only a few status edits per channel per 10 minutes. MELO
                  throttles to one every 12 s and deduplicates identical text.
                </span>
              </div>
              <div className="flex items-start gap-2 rounded-lg border border-white/5 bg-black/20 p-2">
                <Info size={12} className="mt-0.5 shrink-0 text-violet-300" />
                <span className="text-[var(--color-muted)]">
                  <strong className="text-white">Not Rich Presence</strong> — a bot cannot set a human listener&apos;s activity. See{' '}
                  <Link href="/developer" className="text-violet-300">Developer → roadmap</Link> for the documented limitations.
                </span>
              </div>
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="!p-4">
            <SectionTitle title="Live state" subtitle="Reported by the bot after the last write." icon={<Mic2 size={15} className="text-violet-300" />} />
            {state ? (
              <div className="space-y-1.5 text-[11px]">
                <div className="flex justify-between border-b border-white/5 pb-1">
                  <span className="text-[var(--color-dim)]">Channel</span>
                  <span className="font-mono text-[10px] text-zinc-300">{state.channelId}</span>
                </div>
                <div className="flex justify-between border-b border-white/5 pb-1">
                  <span className="text-[var(--color-dim)]">Text</span>
                  <span className="max-w-[180px] truncate text-right text-zinc-200">{state.text || '(empty)'}</span>
                </div>
                <div className="flex justify-between border-b border-white/5 pb-1">
                  <span className="text-[var(--color-dim)]">Updated</span>
                  <span className="text-zinc-300">{new Date(state.updatedAt).toLocaleTimeString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--color-dim)]">Status</span>
                  {state.error ? <Badge tone="red">error</Badge> : <Badge tone="green">written</Badge>}
                </div>
                {state.error ? <p className="rounded-lg border border-rose-400/20 bg-rose-500/[0.06] p-2 text-[10px] text-rose-200">{state.error}</p> : null}
              </div>
            ) : (
              <EmptyState
                icon={<Radio size={20} />}
                title="No write yet"
                description="The bot updates status automatically every 20 seconds when a track is playing. Use “Apply current track” to force one now."
                action={snapshot?.current ? <button type="button" className="btn btn-primary !text-xs" onClick={() => void call('apply')}>Apply now</button> : undefined}
              />
            )}
          </Card>

          <Card className="!p-4">
            <SectionTitle title="Recent writes" subtitle="Deduplicated history in this tab." icon={<Sparkles size={15} className="text-violet-300" />} />
            {history.length === 0 ? (
              <p className="text-[10.5px] text-[var(--color-dim)]">Writes will appear here after you apply a status.</p>
            ) : (
              <ul className="space-y-1">
                {history.map((entry) => (
                  <li key={`${entry.updatedAt}-${entry.text}`} className="rounded-lg border border-white/5 bg-black/20 px-2 py-1.5">
                    <p className="truncate text-[10.5px] text-zinc-200">{entry.text || '(cleared)'}</p>
                    <p className="text-[9px] text-[var(--color-dim)]">{new Date(entry.updatedAt).toLocaleTimeString()}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="!p-4">
            <p className="text-[11px] leading-relaxed text-[var(--color-muted)]">
              <strong className="text-white">Bot presence</strong> is separate: MELO also sets its own activity to the current track (that is
              the bot account, not you). Both surfaces are driven by the same snapshot.
            </p>
            <div className="mt-2">
              <SparkleHint>
                When the queue ends and 24/7 is disabled, MELO clears the status and leaves the channel — no stale “now playing” text is left behind.
              </SparkleHint>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
