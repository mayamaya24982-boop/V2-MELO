'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Check, Crown, HelpCircle, Layers, Sparkles, Users, Zap, Shield, Gauge, X } from 'lucide-react';
import clsx from 'clsx';
import { AppFrame } from '@/components/app-frame';
import { Badge, Card, SectionTitle, SparkleHint } from '@/components/ui';

/**
 * Premium screen.
 *
 * MELO's premium model is deliberately modest: every core feature is free and
 * premium only affects *scale* limits. Nothing on this page is wired to a fake
 * checkout — entitlements are granted server-side by the operator (see
 * docs/premium.md), and the page states that explicitly.
 */

const TIERS = [
  {
    id: 'free',
    name: 'Free',
    price: '₹0',
    cadence: 'forever',
    blurb: 'Everything you need to run music in a Discord server.',
    features: [
      { text: 'Unlimited playback + queue', included: true },
      { text: 'Full 15-band equalizer + 22 presets', included: true },
      { text: 'Playlists (100 per account, 1,000 tracks each)', included: true },
      { text: 'Lyrics, discovery and statistics', included: true },
      { text: 'Dashboard access for every feature', included: true },
      { text: '1 simultaneous player per server', included: true },
      { text: 'Priority audio node', included: false }
    ]
  },
  {
    id: 'premium',
    name: 'Premium',
    price: '—',
    cadence: 'operator-defined',
    blurb: 'Scale limits for large communities. No feature is taken from free users.',
    featured: true,
    features: [
      { text: 'Everything in Free', included: true },
      { text: 'Multiple simultaneous players per server', included: true },
      { text: 'Raised playlist + queue ceilings', included: true },
      { text: 'Priority audio node during peak load', included: true },
      { text: 'Extended session retention', included: true },
      { text: 'Early access to experimental features', included: true },
      { text: 'Same ad-free, honest product for everyone', included: true }
    ]
  }
];

const FAQ = [
  {
    q: 'Is anything behind a paywall that used to be free?',
    a: 'No. Premium only raises ceilings (players, queue size, playlist count). Core playback, the equalizer, playlists, lyrics, discovery and analytics stay free forever.'
  },
  {
    q: 'How do I get premium?',
    a: 'An operator grants it per Discord account after a subscription/invoice of their own. This dashboard does not process payments and will never ask for card details. When it is granted, the crown appears immediately — the page reads the real flag from the database.'
  },
  {
    q: 'Why can I not see a checkout button?',
    a: 'Because none exists. MELO does not fake a billing flow. If the operator configures a payment provider, the flow is documented in docs/premium.md and the server validates entitlements before enabling any limit.'
  },
  {
    q: 'Do free users get ads or lower audio quality?',
    a: 'No. Audio is identical for everyone — the same Lavalink nodes, the same Opus stream. Premium is capacity, not quality.'
  }
];

export function PremiumView() {
  return (
    <AppFrame>
      <Body />
    </AppFrame>
  );
}

function Body() {
  const [isPremium, setIsPremium] = useState<boolean | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    fetch('/api/me')
      .then((r) => r.json())
      .then((data: { user: { isPremium: boolean } | null }) => setIsPremium(data.user?.isPremium ?? false))
      .catch(() => setIsPremium(false));
  }, []);

  return (
    <div className="animate-fade-up">
      <header className="mb-6 text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[11px] font-medium text-amber-200">
          <Crown size={12} /> MELO Premium
        </span>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-white">Scale, not gatekeeping</h1>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-[var(--color-muted)]">
          Every core feature is free. Premium exists so big servers can run more players, bigger queues and priority audio — never to
          remove something you already have.
        </p>
        {isPremium !== null ? (
          <div className="mt-3 flex justify-center">
            <Badge tone={isPremium ? 'yellow' : 'neutral'}>
              {isPremium ? <><Crown size={10} /> current plan: premium</> : 'current plan: free'}
            </Badge>
          </div>
        ) : null}
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        {TIERS.map((tier) => (
          <div
            key={tier.id}
            className={clsx(
              'relative overflow-hidden rounded-3xl border p-5',
              tier.featured ? 'border-amber-400/30 bg-gradient-to-b from-amber-400/[0.08] via-[#121018]/70 to-[#0a0a11]' : 'border-white/8 bg-[#101018]/70'
            )}
          >
            {tier.featured ? <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-amber-400/15 blur-3xl" /> : null}
            <div className="relative">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-white">{tier.name}</h2>
                {tier.featured ? <Badge tone="yellow"><Sparkles size={10} /> recommended for 5k+ servers</Badge> : null}
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--color-muted)]">{tier.blurb}</p>
              <p className="mt-4 text-3xl font-bold text-white">
                {tier.price} <span className="text-[11px] font-normal text-[var(--color-dim)]">/ {tier.cadence}</span>
              </p>
              <ul className="mt-4 space-y-1.5">
                {tier.features.map((feature) => (
                  <li key={feature.text} className="flex items-start gap-2 text-[11.5px]">
                    {feature.included ? <Check size={13} className="mt-0.5 shrink-0 text-emerald-400" /> : <X size={13} className="mt-0.5 shrink-0 text-[var(--color-dim)]" />}
                    <span className={feature.included ? 'text-zinc-300' : 'text-[var(--color-dim)] line-through'}>{feature.text}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-5">
                {tier.featured ? (
                  <div className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] px-3 py-2 text-[10.5px] leading-relaxed text-amber-200/90">
                    Granted by an operator after purchase is confirmed. Nothing here charges you, and no card details are collected by MELO.
                  </div>
                ) : (
                  <Badge tone="green">active for everyone by default</Badge>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Card className="!p-5">
          <SectionTitle title="Frequently asked" subtitle="No surprises, no dark patterns." icon={<HelpCircle size={15} className="text-violet-300" />} />
          <div className="divide-y divide-white/5">
            {FAQ.map((item, index) => (
              <div key={item.q}>
                <button type="button" className="flex w-full items-center justify-between gap-3 py-2.5 text-left" onClick={() => setOpenFaq(openFaq === index ? null : index)}>
                  <span className="text-[12px] font-medium text-white">{item.q}</span>
                  <span className={clsx('text-[var(--color-dim)] transition-transform', openFaq === index && 'rotate-45')}>+</span>
                </button>
                {openFaq === index ? <p className="pb-3 text-[11px] leading-relaxed text-[var(--color-muted)]">{item.a}</p> : null}
              </div>
            ))}
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="!p-4">
            <SectionTitle title="What premium changes" subtitle="Concrete, measurable limits." icon={<Gauge size={15} className="text-violet-300" />} />
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-left text-[var(--color-dim)]">
                  <th className="pb-1.5 font-medium">Limit</th>
                  <th className="pb-1.5 font-medium">Free</th>
                  <th className="pb-1.5 font-medium">Premium</th>
                </tr>
              </thead>
              <tbody className="text-zinc-300">
                {[
                  ['Players / server', '1', '3'],
                  ['Queue size', '500', '2,000'],
                  ['Playlists / user', '100', '300'],
                  ['Tracks / playlist', '1,000', '3,000'],
                  ['Saved queues', '20', '100']
                ].map(([limit, free, premium]) => (
                  <tr key={limit} className="border-t border-white/5">
                    <td className="py-1.5 text-[var(--color-muted)]">{limit}</td>
                    <td className="py-1.5">{free}</td>
                    <td className="py-1.5 text-amber-200">{premium}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card className="!p-4">
            <div className="flex items-start gap-2 text-[10.5px] leading-relaxed text-[var(--color-muted)]">
              <Shield size={14} className="mt-0.5 shrink-0 text-emerald-400" />
              <span>
                Limits are enforced server-side by the same code the bot uses. Changing them in the dashboard cannot bypass the check —
                the bot re-validates every request. Premium flags are stored in <code className="text-violet-200">users.is_premium</code>.
              </span>
            </div>
            <div className="mt-3 flex gap-2">
              <Link href="/support" className="btn btn-ghost flex-1 !py-1.5 text-[11px]">
                Contact operator
              </Link>
              <Link href="/settings" className="btn btn-ghost flex-1 !py-1.5 text-[11px]">
                Limits in settings
              </Link>
            </div>
          </Card>

          <div className="grid grid-cols-3 gap-2">
            {[
              { icon: <Users size={14} />, label: 'players' },
              { icon: <Layers size={14} />, label: 'queues' },
              { icon: <Zap size={14} />, label: 'nodes' }
            ].map((item) => (
              <div key={item.label} className="glass-soft grid place-items-center gap-1 py-3 text-violet-300">
                {item.icon}
                <span className="text-[9.5px] uppercase tracking-wider text-[var(--color-dim)]">{item.label}</span>
              </div>
            ))}
          </div>

          <SparkleHint>Premium never alters audio quality. Everyone hears the same stream at the same bitrate.</SparkleHint>
        </div>
      </div>
    </div>
  );
}
