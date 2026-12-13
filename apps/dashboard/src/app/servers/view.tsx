'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Bot, Check, Copy, Loader2, Music2, Plus, RefreshCw, Server, ShieldAlert, WifiOff, Headphones, Radio } from 'lucide-react';
import clsx from 'clsx';
import type { BridgeGuildSummary, ServerConfigRecord } from '@melo/shared';
import { AppFrame, usePlayerContext } from '@/components/app-frame';
import { Badge, Card, EmptyState, ErrorState, StatTile } from '@/components/ui';
import { toast } from '@/components/shell';
import { formatDurationShort } from '@/lib/format';

export function ServersView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

function Body() {
  const player = usePlayerContext();
  const [selected, setSelected] = useState<BridgeGuildSummary | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string>('');
  const [loadingInvite, setLoadingInvite] = useState(false);

  const copyInvite = async () => {
    setLoadingInvite(true);
    try {
      const response = await fetch('/api/invite');
      const data = (await response.json()) as { url?: string; error?: string };
      if (data.url) {
        setInviteUrl(data.url);
        await navigator.clipboard.writeText(data.url).catch(() => undefined);
        toast('Invite link copied to clipboard', 'success');
      } else {
        toast(data.error ?? 'Invite link unavailable', 'error');
      }
    } finally {
      setLoadingInvite(false);
    }
  };

  if (player.guildsError) {
    return <ErrorState title="Could not load servers" description={player.guildsError} retry={<button type="button" className="btn btn-ghost !text-xs" onClick={player.refreshGuilds}>Retry</button>} />;
  }

  return (
    <div className="animate-fade-up">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Servers</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <Server size={22} className="text-violet-300" /> Your communities
          </h1>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-[var(--color-muted)]">
            MELO can only appear in servers where it has been invited. The list below is read live from Discord and filtered to servers
            where you are a member.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={player.refreshGuilds}>
            <RefreshCw size={13} /> Refresh
          </button>
          <button type="button" className="btn btn-primary !py-1.5 text-xs" onClick={() => void copyInvite()} disabled={loadingInvite}>
            {loadingInvite ? <Loader2 size={13} className="spin" /> : <Plus size={13} />} Invite MELO
          </button>
        </div>
      </header>

      <section className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatTile label="Servers with MELO" value={String(player.guilds.length)} hint={`${player.guilds.filter((g) => g.active).length} playing now`} icon={<Server size={17} />} accent />
        <StatTile label="Bridge" value={player.bridgeOnline ? 'online' : 'offline'} hint="bot worker connection" icon={<Radio size={17} />} />
        <StatTile label="Realtime" value={player.connected ? 'connected' : 'offline'} hint="dashboard socket" icon={<Bot size={17} />} />
      </section>

      {inviteUrl ? (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/[0.07] px-3 py-2 text-[11px] text-emerald-200">
          <Check size={13} className="shrink-0" />
          <span className="truncate">Invite link: {inviteUrl}</span>
          <button type="button" className="ml-auto inline-flex items-center gap-1 rounded-lg border border-emerald-400/25 px-2 py-1 hover:bg-emerald-500/10" onClick={() => void navigator.clipboard.writeText(inviteUrl)}>
            <Copy size={11} /> Copy
          </button>
        </div>
      ) : null}

      {player.guildsLoading ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="skeleton h-36" />)}
        </div>
      ) : player.guilds.length === 0 ? (
        <EmptyState
          icon={<Headphones size={26} />}
          title="MELO is not in any of your servers yet"
          description="Invite MELO with the button above, then refresh. Audio nodes need the bot to be running — if the operator has not deployed it, the invite will still work but music needs a live worker."
          action={
            <button type="button" className="btn btn-primary !text-xs" onClick={() => void copyInvite()}>
              <Plus size={13} /> Get invite link
            </button>
          }
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {player.guilds.map((guild) => (
            <div key={guild.id} className={clsx('glass card-hover overflow-hidden', player.activeGuildId === guild.id && 'glow-ring')}>
              <div className="flex items-center gap-3 p-4">
                <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-violet-500/15">
                  {guild.iconUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={guild.iconUrl} alt={guild.name} className="h-full w-full object-cover" />
                  ) : (
                    <div className="grid h-full w-full place-items-center text-lg font-bold text-violet-200">{guild.name.slice(0, 1)}</div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold text-white">{guild.name}</p>
                  <p className="text-[10.5px] text-[var(--color-muted)]">
                    {guild.memberCount?.toLocaleString() ?? '—'} members
                  </p>
                </div>
                {guild.active ? <Badge tone="green">playing</Badge> : <Badge tone="neutral">idle</Badge>}
              </div>
              {guild.session ? (
                <div className="mx-4 mb-3 rounded-xl border border-white/6 bg-black/25 p-2">
                  <p className="truncate text-[11px] text-white">{guild.session.current?.info.title ?? 'Between tracks'}</p>
                  <p className="truncate text-[9.5px] text-[var(--color-dim)]">
                    {guild.session.voiceChannelName ?? 'voice'} · {guild.session.queue.length} queued · {formatDurationShort(guild.session.positionMs)} elapsed
                  </p>
                </div>
              ) : null}
              <div className="flex gap-1.5 border-t border-white/5 p-2.5">
                <button
                  type="button"
                  className="btn btn-ghost flex-1 !py-1.5 text-[11px]"
                  onClick={() => {
                    player.setActiveGuild(guild.id);
                    toast(`${guild.name} is now the active server`, 'success');
                  }}
                >
                  {player.activeGuildId === guild.id ? <Check size={11} /> : <ArrowRight size={11} />}
                  {player.activeGuildId === guild.id ? 'Active' : 'Make active'}
                </button>
                <button type="button" className="btn btn-ghost flex-1 !py-1.5 text-[11px]" onClick={() => setSelected(guild)}>
                  Settings
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Card className="mt-4 !p-4">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
          <ShieldAlert size={14} className="text-amber-300" /> Permissions MELO asks for
        </h2>
        <div className="mt-2 grid gap-2 text-[10.5px] leading-relaxed text-[var(--color-muted)] sm:grid-cols-2">
          {[
            ['View Channels', 'read the music and request channels you configure'],
            ['Send Messages + Embed Links', 'post now-playing panels and queue pages'],
            ['Use External Emojis', 'render MELO emoji with unicode fallback'],
            ['Connect + Speak', 'join voice and stream audio'],
            ['Use Voice Activity', 'needed for stable voice streaming in some setups'],
            ['Set Voice Channel Status', 'optional: show the current track under the channel name']
          ].map(([name, why]) => (
            <div key={name} className="flex items-start gap-2 rounded-lg border border-white/5 bg-black/20 p-2">
              <Music2 size={12} className="mt-0.5 shrink-0 text-violet-300" />
              <span>
                <strong className="text-white">{name}</strong> — {why}
              </span>
            </div>
          ))}
        </div>
      </Card>

      {selected ? (
        <ServerSettingsDialog guild={selected} onClose={() => setSelected(null)} />
      ) : null}
    </div>
  );
}

function ServerSettingsDialog({ guild, onClose }: { guild: BridgeGuildSummary; onClose: () => void }) {
  const [config, setConfig] = useState<ServerConfigRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch(`/api/config?guildId=${guild.id}`)
      .then(async (r) => {
        if (r.status === 403) throw new Error('You must be a member of this server to edit its settings.');
        if (!r.ok) throw new Error('Could not load configuration');
        return r.json() as Promise<{ config: ServerConfigRecord }>;
      })
      .then((data) => setConfig(data.config))
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [guild.id]);

  const save = async () => {
    if (!config) return;
    setSaving(true);
    try {
      const response = await fetch('/api/config', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...config, guildId: guild.id })
      });
      const data = (await response.json()) as { config?: ServerConfigRecord; error?: string };
      if (!response.ok) throw new Error(data.error ?? 'Save failed (requires Manage Server)');
      setConfig(data.config!);
      toast('Server settings saved', 'success');
      onClose();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 px-3 py-4 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-labelledby="server-settings">
      <div className="glass max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id="server-settings" className="text-[16px] font-semibold text-white">
              {guild.name} · settings
            </h2>
            <p className="text-[11px] text-[var(--color-muted)]">Writes are validated by the bot with the Manage Server permission.</p>
          </div>
          <button type="button" className="btn btn-ghost !px-2 !py-1 text-[11px]" onClick={onClose}>
            Close
          </button>
        </div>

        {loading ? (
          <div className="mt-4 space-y-2">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-10" />)}</div>
        ) : error ? (
          <ErrorState description={error} />
        ) : config ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <NumberField label="Default volume" value={config.defaultVolume} min={0} max={200} onChange={(defaultVolume) => setConfig({ ...config, defaultVolume })} />
            <NumberField label="Max queue size" value={config.maxQueueSize} min={10} max={5000} onChange={(maxQueueSize) => setConfig({ ...config, maxQueueSize })} />
            <NumberField label="Vote-skip ratio" value={Math.round(config.voteSkipRatio * 100)} min={10} max={100} suffix="%" onChange={(value) => setConfig({ ...config, voteSkipRatio: value / 100 })} />
            <NumberField label="Fair queue window" value={config.fairQueueMaxAhead} min={1} max={20} onChange={(fairQueueMaxAhead) => setConfig({ ...config, fairQueueMaxAhead })} />
            <ToggleField label="Vote skip" checked={config.voteSkipEnabled} onChange={(voteSkipEnabled) => setConfig({ ...config, voteSkipEnabled })} />
            <ToggleField label="Autoplay by default" checked={config.autoplayDefault} onChange={(autoplayDefault) => setConfig({ ...config, autoplayDefault })} />
            <ToggleField label="Fair queue" checked={config.fairQueueEnabled} onChange={(fairQueueEnabled) => setConfig({ ...config, fairQueueEnabled })} />
            <ToggleField label="Announce now playing" checked={config.announceNowPlaying} onChange={(announceNowPlaying) => setConfig({ ...config, announceNowPlaying })} />
            <ToggleField label="24/7 mode" checked={config.twentyFourSeven} onChange={(twentyFourSeven) => setConfig({ ...config, twentyFourSeven })} />
            <ToggleField label="Restrict controls to DJ" checked={config.restrictToDj} onChange={(restrictToDj) => setConfig({ ...config, restrictToDj })} />
            <label className="sm:col-span-2">
              <span className="text-[11px] font-medium text-[var(--color-muted)]">DJ role IDs (comma separated)</span>
              <input
                value={config.djRoleIds.join(', ')}
                onChange={(e) => setConfig({ ...config, djRoleIds: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                placeholder="123456789012345678, 987654321098765432"
                className="input mt-1 w-full"
              />
            </label>
            <label className="sm:col-span-2">
              <span className="text-[11px] font-medium text-[var(--color-muted)]">Request channel ID (MELO listens for /play here)</span>
              <input
                value={config.requestChannelId ?? ''}
                onChange={(e) => setConfig({ ...config, requestChannelId: e.target.value.trim() || null })}
                placeholder="optional"
                className="input mt-1 w-full"
              />
            </label>
            <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
              <button type="button" className="btn btn-ghost !text-xs" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary !text-xs" onClick={() => void save()} disabled={saving}>
                {saving ? <Loader2 size={12} className="spin" /> : <Check size={12} />} Save settings
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function NumberField({ label, value, min, max, onChange, suffix }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void; suffix?: string }) {
  return (
    <label className="block">
      <span className="text-[11px] font-medium text-[var(--color-muted)]">{label}</span>
      <div className="mt-1 flex items-center gap-2">
        <input
          type="range"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="melo-range flex-1"
          style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }}
          aria-label={label}
        />
        <span className="w-12 text-right font-mono text-[11px] text-zinc-300">
          {value}
          {suffix ?? ''}
        </span>
      </div>
    </label>
  );
}

function ToggleField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-center justify-between rounded-xl border border-white/6 bg-black/20 px-3 py-2">
      <span className="text-[11.5px] text-white">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={clsx('relative h-5 w-9 shrink-0 rounded-full transition', checked ? 'bg-violet-500' : 'bg-white/12')}
      >
        <span className={clsx('absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
      </button>
    </label>
  );
}
