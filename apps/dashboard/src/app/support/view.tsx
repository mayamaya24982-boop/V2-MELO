'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Bug, ChevronDown, ExternalLink, HelpCircle, LifeBuoy, MessageSquare, ScrollText, ShieldCheck, Terminal } from 'lucide-react';
import clsx from 'clsx';
import { AppFrame } from '@/components/app-frame';
import { Badge, Card, SectionTitle, SparkleHint } from '@/components/ui';

const SECTIONS = [
  {
    title: 'Getting started',
    items: [
      {
        q: 'MELO is in my server but nothing plays.',
        a: 'Run /join while you are in a voice channel, or simply run /play — the bot joins automatically. If it still fails, check that the bot has Connect + Speak in that channel and that an audio node is connected (Developer → Audio nodes).'
      },
      {
        q: 'Why does the dashboard say the bridge is offline?',
        a: 'The dashboard and bot are separate processes. The dashboard needs BOT_INTERNAL_URL + BOT_BRIDGE_SECRET matching the bot, and the bot must be running. Playback control is unavailable until the bridge reconnects — the UI shows this instead of pretending buttons work.'
      },
      {
        q: 'How do I invite MELO to a new server?',
        a: 'Open Servers → Invite MELO. The link is generated server-side from DISCORD_CLIENT_ID with only the permissions MELO needs.'
      }
    ]
  },
  {
    title: 'Audio & quality',
    items: [
      {
        q: 'Why can everyone hear my equalizer changes?',
        a: 'Because Discord does not let bots process individual listeners\' audio. MELO applies filters on the shared stream the bot sends to the channel, so the whole channel hears the same curve. Personal presets are saved per account but still affect the shared stream when applied.'
      },
      {
        q: 'Audio crackles or clips at high volume.',
        a: 'MELO lowers the preamp automatically when boosts exceed 0 dBFS (floor 0.35×). If you still hear clipping, reduce the band boosts or the server volume — the bot volume goes to 200%, which can saturate small speakers.'
      },
      {
        q: 'A song sounds sped up or slowed down.',
        a: 'Check Audio Studio → Timescale. Nightcore/vaporwave modes change speed and pitch. Set Timescale to off or reset the studio.'
      }
    ]
  },
  {
    title: 'Libraries & privacy',
    items: [
      {
        q: 'Who can see my playlists?',
        a: 'Only you, unless you mark one public. The API filters by owner before returning rows, and playlists default to private at creation time.'
      },
      {
        q: 'Can I move my playlists between servers?',
        a: 'Yes. Export gives you a melo.playlist.v1 JSON file, and Import re-creates the playlist on any account with MELO — no lock-in.'
      },
      {
        q: 'How do I delete my data?',
        a: 'History has a clear-all action. Playlists, notes and bookmarks can be deleted individually. For full account erasure, ask the operator via the Discord support server; the operator runs the documented deletion procedure (see docs/operations.md).'
      }
    ]
  },
  {
    title: 'Troubleshooting',
    items: [
      {
        q: 'A track skips instantly.',
        a: 'Usually a source failure (removed video, region lock, expired stream). MELO logs the error, marks the node state and moves to the next track; retry a different source with /play link:.'
      },
      {
        q: 'The bot left the channel after a while.',
        a: 'MELO leaves an empty channel after the configured timeout, or when the queue drains and 24/7 is off. Enable 24/7 in Server settings to keep it connected.'
      },
      {
        q: 'Lyrics are missing for a song.',
        a: 'Lyrics come from LRCLIB. Unofficial uploads, remixes and brand-new releases are often missing. MELO shows "no lyrics" instead of inventing text — search by title on the lyrics page for alternatives.'
      }
    ]
  }
];

export function SupportView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

function Body() {
  const [open, setOpen] = useState<string | null>(SECTIONS[0]!.items[0]!.q);
  const [reportText, setReportText] = useState('');
  const [copied, setCopied] = useState(false);

  const buildDiagnostics = async () => {
    const lines = [
      `MELO support report — ${new Date().toISOString()}`,
      `user agent: ${navigator.userAgent}`,
      `viewport: ${window.innerWidth}×${window.innerHeight}`,
      `page: ${window.location.pathname}`
    ];
    try {
      const health = await fetch('/api/health').then((r) => r.json());
      lines.push(`health: ${JSON.stringify({ ok: health.ok, database: health.database, bridge: health.bridge, botVersion: health.bot?.version, nodes: health.bot?.nodes?.length })}`);
    } catch {
      lines.push('health: unavailable');
    }
    setReportText(lines.join('\n'));
    await navigator.clipboard.writeText(lines.join('\n')).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="animate-fade-up">
      <header className="mb-5">
        <p className="text-[11px] uppercase tracking-[0.2em] text-violet-300/80">Support</p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
          <LifeBuoy size={22} className="text-violet-300" /> Help centre
        </h1>
        <p className="mt-1 max-w-xl text-xs leading-relaxed text-[var(--color-muted)]">
          Answers reflect how MELO actually behaves — if a feature is limited by Discord's platform, it says so here instead of blaming
          your setup.
        </p>
      </header>

      <div className="grid gap-4 xl:grid-cols-[1.7fr_1fr]">
        <div className="space-y-3">
          {SECTIONS.map((section) => (
            <Card key={section.title} className="!p-4">
              <h2 className="mb-1.5 text-[13px] font-semibold text-white">{section.title}</h2>
              <div className="divide-y divide-white/5">
                {section.items.map((item) => (
                  <div key={item.q}>
                    <button type="button" className="flex w-full items-start justify-between gap-3 py-2 text-left" onClick={() => setOpen(open === item.q ? null : item.q)}>
                      <span className="text-[11.5px] font-medium text-zinc-100">{item.q}</span>
                      <ChevronDown size={13} className={clsx('mt-0.5 shrink-0 text-[var(--color-dim)] transition-transform', open === item.q && 'rotate-180')} />
                    </button>
                    {open === item.q ? <p className="pb-2.5 text-[11px] leading-relaxed text-[var(--color-muted)]">{item.a}</p> : null}
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>

        <div className="space-y-4">
          <Card className="!p-4">
            <SectionTitle title="Contact" subtitle="Where to actually reach a human." icon={<MessageSquare size={15} className="text-violet-300" />} />
            <ul className="space-y-1.5 text-[11px] leading-relaxed text-[var(--color-muted)]">
              <li className="rounded-lg border border-white/5 bg-black/20 p-2">
                <strong className="text-white">Discord support server</strong> — the fastest channel. The invite is published by the operator who deployed this instance; ask them for it.
              </li>
              <li className="rounded-lg border border-white/5 bg-black/20 p-2">
                <strong className="text-white">GitHub issues</strong> — for reproducible bugs and feature requests.
                <a href="https://github.com/mayamaya24982-boop/V2-MELO/issues" target="_blank" rel="noreferrer noopener" className="ml-1 inline-flex items-center gap-0.5 text-violet-300 hover:text-violet-200">
                  open <ExternalLink size={10} />
                </a>
              </li>
              <li className="rounded-lg border border-white/5 bg-black/20 p-2">
                <strong className="text-white">Security</strong> — report privately to the operator; never post tokens or database URLs in public channels.
              </li>
            </ul>
          </Card>

          <Card className="!p-4">
            <SectionTitle title="Diagnostics bundle" subtitle="Attach this to a bug report." icon={<Bug size={15} className="text-violet-300" />} />
            <p className="text-[10.5px] leading-relaxed text-[var(--color-muted)]">
              Collects non-sensitive facts: database reachability, bridge state, bot version and node count. It never includes tokens, session
              cookies, or your Discord id.
            </p>
            <button type="button" className="btn btn-primary mt-2 w-full !py-2 text-xs" onClick={() => void buildDiagnostics()}>
              <Terminal size={12} /> {copied ? 'Copied to clipboard' : 'Generate & copy report'}
            </button>
            {reportText ? <pre className="mt-2 max-h-40 overflow-auto rounded-lg border border-white/6 bg-black/40 p-2 font-mono text-[9.5px] leading-relaxed text-zinc-300">{reportText}</pre> : null}
          </Card>

          <Card className="!p-4">
            <SectionTitle title="Policies" subtitle="What MELO promises." icon={<ShieldCheck size={15} className="text-violet-300" />} />
            <ul className="space-y-1.5 text-[10.5px] leading-relaxed text-[var(--color-muted)]">
              <li className="flex items-start gap-2">
                <ScrollText size={12} className="mt-0.5 shrink-0 text-violet-300" />
                <span>Follows the Discord Developer Terms and Application Terms — no message scraping, no self-bots, no automated DMs.</span>
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck size={12} className="mt-0.5 shrink-0 text-violet-300" />
                <span>Uses legitimate lyrics sources (LRCLIB) and respects source provider terms; no DRM circumvention.</span>
              </li>
              <li className="flex items-start gap-2">
                <HelpCircle size={12} className="mt-0.5 shrink-0 text-violet-300" />
                <span>Privacy-first playlists, explicit sharing, and user-controlled data deletion.</span>
              </li>
            </ul>
            <div className="mt-2.5">
              <SparkleHint>If a page or command misbehaves, the diagnostics bundle plus the time it happened is the fastest path to a fix.</SparkleHint>
            </div>
            <Link href="/developer" className="btn btn-ghost mt-2.5 w-full !py-1.5 text-[11px]">
              Open live diagnostics
            </Link>
          </Card>

          <div className="rounded-2xl border border-white/8 bg-black/25 p-3">
            <p className="flex items-center gap-1.5 text-[10.5px] font-medium text-white">
              <Badge tone="green">stable</Badge> v1.0.0
            </p>
            <p className="mt-1 text-[10px] leading-relaxed text-[var(--color-dim)]">
              Core playback, EQ, playlists, lyrics and dashboard are stable. Experimental items are labelled in Developer → roadmap.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
