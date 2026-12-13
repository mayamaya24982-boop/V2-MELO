'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Activity, AlertTriangle, CheckCircle2, ChevronDown, Cpu, Database, Gauge, HardDrive, RefreshCw, Server,
  Terminal, Timer, Wifi, WifiOff, XCircle
} from 'lucide-react';
import clsx from 'clsx';
import { AppFrame } from '@/components/app-frame';
import { Badge, Card, ErrorState, SectionTitle, Skeleton, StatTile } from '@/components/ui';
import { toast } from '@/components/shell';
import { formatDurationShort } from '@/lib/format';

interface HealthPayload {
  ok: boolean;
  database: { connected: boolean; latencyMs: number | null };
  bot: {
    version: string;
    uptimeSeconds: number;
    connected: boolean;
    pingMs: number | null;
    guilds: number;
    users: number;
    nodes: Array<{ id: string; connected: boolean; players: number; pingMs: number | null }>;
    memoryMb: number;
  } | null;
  bridge: 'online' | 'offline';
  time: string;
}

const ROADMAP = [
  {
    title: 'Browser companion player (experimental)',
    status: 'experimental',
    detail:
      'Per-listener EQ in the browser would require a separate audio client, because Discord does not expose per-listener processing to bots. The plan is an opt-in web player that streams the Lavalink output through WebAudio and applies personal curves — only for the person listening in the browser.'
  },
  {
    title: '/stream video watch-party',
    status: 'research',
    detail:
      'Discord does not offer a public bot API for screen/video streaming. Verified alternatives are Discord Activities (embedded web apps), Go Live (manual, user-driven) and bot-posted sync links. MELO keeps /stream documented as experimental and never pretends to stream video.'
  },
  {
    title: 'Rich Presence for listeners',
    status: 'unsupported',
    detail:
      'A bot can only change its own presence. Changing a human listener\'s Rich Presence needs the Discord Social SDK in a Native app with each user opting in. MELO updates the bot presence and voice channel status only.'
  },
  {
    title: 'Listening parties with shared control',
    status: 'planned',
    detail:
      'The engine already tracks listeners and has fair-queue primitives. A party would add a lobby table, pass-the-aux permissions and a sync heartbeat; not shipped yet.'
  }
];

export function DeveloperView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

function Body() {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openRoadmap, setOpenRoadmap] = useState<string | null>(ROADMAP[0]!.title);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/health', { cache: 'no-store' });
      const data = (await response.json()) as HealthPayload;
      setHealth(data);
      if (!response.ok && !data.database.connected) setError('Database unreachable');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const dbOk = health?.database.connected ?? false;
  const botOk = health?.bot?.connected ?? false;
  const nodes = health?.bot?.nodes ?? [];

  return (
    <div className="animate-fade-up">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Developer</p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <Gauge size={22} className="text-violet-300" /> Diagnostics & health
          </h1>
          <p className="mt-1 text-xs text-[var(--color-muted)]">Live from the running services — refreshed every 30 seconds.</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={health?.ok ? 'green' : 'red'}>
            {health?.ok ? <CheckCircle2 size={10} /> : <XCircle size={10} />} {health?.ok ? 'all systems go' : 'degraded'}
          </Badge>
          <button type="button" className="btn btn-ghost !py-1.5 text-xs" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={13} className={loading ? 'spin' : ''} /> Refresh
          </button>
        </div>
      </header>

      {error ? <ErrorState description={error} retry={<button type="button" className="btn btn-ghost !text-xs" onClick={() => void load()}>Retry</button>} /> : null}

      {loading && !health ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
          <Skeleton className="h-48" />
        </div>
      ) : health ? (
        <>
          <section className="mb-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile label="Database" value={dbOk ? `${health.database.latencyMs ?? 0} ms` : 'offline'} hint="PostgreSQL round trip" icon={<Database size={18} />} accent={dbOk} />
            <StatTile label="Bot bridge" value={health.bridge} hint={health.bot ? `v${health.bot.version}` : 'bot worker unreachable'} icon={<Server size={18} />} />
            <StatTile label="Uptime" value={health.bot ? formatDurationShort(health.bot.uptimeSeconds * 1000) : '—'} hint={health.bot ? `${health.bot.guilds} guilds` : 'unknown'} icon={<Timer size={18} />} />
            <StatTile label="Memory" value={health.bot ? `${health.bot.memoryMb} MB` : '—'} hint="bot process RSS" icon={<HardDrive size={18} />} />
          </section>

          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Card className="!p-4">
              <SectionTitle title="Audio nodes" subtitle="Lavalink connection pool" icon={<Cpu size={15} className="text-violet-300" />} />
              {nodes.length === 0 ? (
                <p className="text-[11px] text-[var(--color-dim)]">No audio nodes reported. The bot may be offline or its node list is empty.</p>
              ) : (
                <ul className="space-y-1.5">
                  {nodes.map((node) => (
                    <li key={node.id} className="flex items-center gap-2 rounded-xl border border-white/6 bg-black/20 p-2.5">
                      <span className={clsx('grid h-8 w-8 place-items-center rounded-lg', node.connected ? 'bg-emerald-500/12 text-emerald-300' : 'bg-rose-500/12 text-rose-300')}>
                        {node.connected ? <Wifi size={14} /> : <WifiOff size={14} />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-medium text-white">{node.id}</p>
                        <p className="text-[10px] text-[var(--color-dim)]">
                          {node.players} players · {node.pingMs !== null ? `${node.pingMs} ms` : 'no ping'}
                        </p>
                      </div>
                      <Badge tone={node.connected ? 'green' : 'red'}>{node.connected ? 'connected' : 'down'}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="!p-4">
              <SectionTitle title="Discord gateway" subtitle="Bot connection state" icon={<Activity size={15} className="text-violet-300" />} />
              <div className="space-y-1.5 text-[11px]">
                {[
                  ['Connected', health.bot?.connected ? 'yes' : 'no'],
                  ['WebSocket ping', health.bot?.pingMs !== null ? `${health.bot?.pingMs} ms` : '—'],
                  ['Guilds', String(health.bot?.guilds ?? 0)],
                  ['Cached users', String(health.bot?.users ?? 0)],
                  ['Version', health.bot?.version ?? '—'],
                  ['Checked at', new Date(health.time).toLocaleTimeString()]
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between border-b border-white/5 pb-1">
                    <span className="text-[var(--color-dim)]">{label}</span>
                    <span className="font-mono text-zinc-200">{value}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Card className="mt-4 !p-4">
            <SectionTitle title="Health endpoint" subtitle="Public JSON probe used by Render and uptime monitors." icon={<Terminal size={15} className="text-violet-300" />} />
            <div className="flex flex-wrap items-center gap-2">
              <code className="flex-1 rounded-lg border border-white/6 bg-black/40 px-2.5 py-1.5 font-mono text-[10.5px] text-violet-200">GET /api/health</code>
              <button
                type="button"
                className="btn btn-ghost !py-1.5 text-xs"
                onClick={async () => {
                  try {
                    const response = await fetch('/api/health');
                    const text = await response.json();
                    await navigator.clipboard.writeText(JSON.stringify(text, null, 2));
                    toast('Health JSON copied', 'success');
                  } catch {
                    toast('Could not copy', 'error');
                  }
                }}
              >
                Copy JSON
              </button>
            </div>
            <pre className="mt-2 max-h-48 overflow-auto rounded-xl border border-white/6 bg-black/40 p-3 font-mono text-[10px] leading-relaxed text-zinc-300">
{JSON.stringify(health, null, 2)}
            </pre>
          </Card>
        </>
      ) : null}

      <Card className="mt-4 !p-4">
        <SectionTitle
          title="Experimental & roadmap"
          subtitle="Honest status for things MELO cannot fully deliver on Discord's current platform."
          icon={<AlertTriangle size={15} className="text-amber-300" />}
        />
        <div className="space-y-1.5">
          {ROADMAP.map((item) => (
            <div key={item.title} className="overflow-hidden rounded-xl border border-white/6 bg-black/20">
              <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left" onClick={() => setOpenRoadmap(openRoadmap === item.title ? null : item.title)}>
                <Badge tone={item.status === 'unsupported' ? 'red' : item.status === 'research' ? 'yellow' : 'violet'}>{item.status}</Badge>
                <span className="flex-1 text-[11.5px] font-medium text-white">{item.title}</span>
                <ChevronDown size={13} className={clsx('text-[var(--color-dim)] transition-transform', openRoadmap === item.title && 'rotate-180')} />
              </button>
              {openRoadmap === item.title ? <p className="px-3 pb-3 text-[10.5px] leading-relaxed text-[var(--color-muted)]">{item.detail}</p> : null}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
