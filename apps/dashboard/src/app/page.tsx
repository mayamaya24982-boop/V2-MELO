import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowRight, AudioWaveform, BarChart3, Check, Compass, Crown, Disc3, DiscAlbum, Headphones, Layers,
  ListMusic, Mic2, ShieldCheck, SlidersHorizontal, Sparkles, Zap
} from 'lucide-react';
import { BrandMark } from '@/components/ui';
import { getSession } from '@/lib/auth';

const features = [
  { icon: <Disc3 size={18} />, title: 'Live player', text: 'Real-time playback controls, queue and progress over WebSockets — no fake progress bars.' },
  { icon: <SlidersHorizontal size={18} />, title: '15-band equalizer', text: 'Fifteen real Lavalink bands, 22 presets and an anti-clip preamp that protects the stream.' },
  { icon: <AudioWaveform size={18} />, title: 'Audio Studio', text: 'Nightcore, karaoke, 8D rotation, tremolo, vibrato and channel mixing — all server-side.' },
  { icon: <ListMusic size={18} />, title: 'Smart queue', text: 'Fair rotation, DJ mode, duplicate detection, vote skip and autoplay that can explain itself.' },
  { icon: <Mic2 size={18} />, title: 'Synced lyrics', text: 'LRCLIB-powered lyrics with live line highlighting while the track plays.' },
  { icon: <Compass size={18} />, title: 'Discovery', text: 'Mood mixes and similar-track recommendations built from your own listening history.' },
  { icon: <BarChart3 size={18} />, title: 'Real statistics', text: 'Listening time, top artists and daily activity — computed from your actual plays.' },
  { icon: <ShieldCheck size={18} />, title: 'Privacy first', text: 'Playlists default to private. Only you see your library unless you choose to share.' }
];

export default async function LandingPage() {
  const session = await getSession();
  if (session) redirect('/dashboard');

  return (
    <div className="melo-shell min-h-screen overflow-hidden">
      <div className="mx-auto w-full max-w-6xl px-5 pb-24 pt-6">
        <nav className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandMark size={36} />
            <span className="text-lg font-bold tracking-tight text-white">MELO</span>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/login" className="btn btn-ghost text-xs sm:text-[13px]">
              Sign in
            </Link>
            <a href="https://discord.com/oauth2/authorize?client_id=0" aria-disabled className="hidden cursor-not-allowed opacity-40 sm:inline-flex btn btn-primary text-[13px]" title="Configure DISCORD_CLIENT_ID then use the bot invite link from /servers">
              Add to Discord
            </a>
          </div>
        </nav>

        <header className="mx-auto mt-16 max-w-3xl text-center sm:mt-24">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/25 bg-violet-500/10 px-3 py-1 text-[11px] font-medium text-violet-200">
            <Sparkles size={12} /> Premium Discord music · Lavalink v4 · DAVE‑ready
          </span>
          <h1 className="mt-6 text-balance text-4xl font-bold leading-[1.05] tracking-tight text-white sm:text-6xl">
            Your Music. Your Space.{' '}
            <span className="text-gradient">Your Sound.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-pretty text-sm leading-relaxed text-[var(--color-muted)] sm:text-base">
            MELO is a music platform for Discord servers: a real audio engine, a 15-band studio, personal libraries, synced lyrics
            and an analytics dashboard — all backed by the same source of truth.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link href="/login" className="btn btn-primary px-5 py-2.5 text-sm">
              <DiscordGlyph /> Continue with Discord <ArrowRight size={15} />
            </Link>
            <Link href="/support" className="btn btn-ghost px-5 py-2.5 text-sm">
              Read the docs
            </Link>
          </div>
          <p className="mt-3 text-[11px] text-[var(--color-dim)]">No card required · Free core features forever · Premium is about scale, not gatekeeping</p>
        </header>

        <section className="mt-16 grid gap-3 sm:mt-20 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((feature) => (
            <div key={feature.title} className="glass-soft card-hover p-4">
              <div className="grid h-9 w-9 place-items-center rounded-xl bg-violet-500/12 text-violet-300">{feature.icon}</div>
              <h3 className="mt-3 text-[13px] font-semibold text-white">{feature.title}</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--color-muted)]">{feature.text}</p>
            </div>
          ))}
        </section>

        <section className="glass mt-14 overflow-hidden p-0">
          <div className="grid gap-0 lg:grid-cols-[1.15fr_1fr]">
            <div className="relative p-7 sm:p-9">
              <div className="pointer-events-none absolute -left-24 -top-24 h-64 w-64 rounded-full bg-violet-600/20 blur-3xl" />
              <h2 className="text-xl font-bold text-white sm:text-2xl">Everything is wired to the same engine</h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--color-muted)]">
                When you change the equalizer here, the Discords that MELO plays in change too — because both read the same
                session state. Dashboard actions pass through a permission check on the bot before they touch audio.
              </p>
              <ul className="mt-5 grid gap-2 text-[12px] text-zinc-300 sm:grid-cols-2">
                {['15 real EQ bands', '22 curated presets', 'Anti-clip preamp', 'Personal presets', 'Effects rack', 'Shared EQ labelling'].map((item) => (
                  <li key={item} className="flex items-center gap-2">
                    <Check size={13} className="text-emerald-400" /> {item}
                  </li>
                ))}
              </ul>
              <Link href="/login?next=/equalizer" className="btn btn-primary mt-6 text-[13px]">
                Try the studio <ArrowRight size={14} />
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-white/5 bg-black/25 p-4 lg:border-l lg:border-t-0">
              {[
                { icon: <DiscAlbum size={16} />, label: 'Playlists', value: 'Private by default' },
                { icon: <Layers size={16} />, label: 'Queue', value: 'Fair + DJ mode' },
                { icon: <Headphones size={16} />, label: 'Sessions', value: 'Survives restarts' },
                { icon: <Zap size={16} />, label: 'Recovery', value: 'Auto reconnects' },
                { icon: <Crown size={16} />, label: 'Presence', value: 'Bot only — no fake RPC' },
                { icon: <Check size={16} />, label: 'Streams', value: 'Upload validated' }
              ].map((tile) => (
                <div key={tile.label} className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                  <div className="text-violet-300">{tile.icon}</div>
                  <p className="mt-2 text-[10px] uppercase tracking-[0.14em] text-[var(--color-dim)]">{tile.label}</p>
                  <p className="text-[12px] font-medium text-white">{tile.value}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <footer className="mt-14 flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-6 text-[11px] text-[var(--color-dim)]">
          <p>© {new Date().getFullYear()} MELO. Built for Discord communities.</p>
          <div className="flex gap-4">
            <Link href="/support" className="hover:text-violet-300">Support</Link>
            <Link href="/developer" className="hover:text-violet-300">Status</Link>
            <Link href="/premium" className="hover:text-violet-300">Premium</Link>
          </div>
        </footer>
      </div>
    </div>
  );
}

function DiscordGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M20.317 4.369A19.79 19.79 0 0 0 15.885 3c-.2.36-.43.845-.588 1.232a18.27 18.27 0 0 0-5.594 0A12.6 12.6 0 0 0 9.11 3a19.74 19.74 0 0 0-4.432 1.369C1.845 8.966.92 13.44 1.383 17.85a19.9 19.9 0 0 0 5.993 3.05c.483-.66.914-1.36 1.284-2.096a12.9 12.9 0 0 1-2.02-.978c.17-.124.335-.254.495-.387a14.2 14.2 0 0 0 12.13 0c.16.133.326.263.495.387-.643.385-1.32.71-2.02.978.37.736.8 1.436 1.284 2.096a19.88 19.88 0 0 0 5.993-3.05c.545-5.11-.93-9.545-3.698-13.481ZM8.02 15.33c-1.182 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
    </svg>
  );
}
