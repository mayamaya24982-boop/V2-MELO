import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AlertTriangle, AudioLines, Check, Lock, ShieldCheck } from 'lucide-react';
import { BrandMark } from '@/components/ui';
import { getSession } from '@/lib/auth';

const errors: Record<string, string> = {
  invalid_state: 'The sign-in attempt expired or was tampered with. Please start again.',
  token_exchange: 'Discord rejected the authorization code. Check the OAuth2 redirect URL in the Developer Portal.',
  profile_fetch: 'We could not read your Discord profile. Please try again.',
  oauth_not_configured: 'Discord OAuth is not configured on this deployment. An administrator must set DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET.',
  session_expired: 'Your session expired. Sign in again to continue.',
  unknown: 'An unexpected error occurred during sign-in.'
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const session = await getSession();
  if (session) redirect('/dashboard');
  const params = await searchParams;
  const error = params.error ? (errors[params.error] ?? errors.unknown) : null;
  const next = params.next && params.next.startsWith('/') ? params.next : '/dashboard';

  return (
    <div className="melo-shell grid min-h-screen place-items-center px-4 py-10">
      <div className="w-full max-w-[880px] overflow-hidden rounded-3xl border border-violet-400/15 bg-[#0c0c14]/85 shadow-[0_50px_120px_-40px_rgba(139,92,246,0.45)] backdrop-blur-2xl">
        <div className="grid lg:grid-cols-[1fr_1.05fr]">
          <div className="relative hidden flex-col justify-between p-8 lg:flex">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(600px_300px_at_0%_0%,rgba(139,92,246,0.28),transparent_70%)]" />
            <div className="relative">
              <div className="flex items-center gap-2.5">
                <BrandMark size={40} />
                <div>
                  <p className="text-lg font-bold text-white">MELO</p>
                  <p className="text-[11px] text-[var(--color-muted)]">Your Music. Your Space. Your Sound.</p>
                </div>
              </div>
              <div className="mt-10 space-y-3">
                {[
                  'Live playback control from any device',
                  'Private playlists with real exports',
                  'A 15-band studio the whole server hears',
                  'Honest analytics — only your real plays'
                ].map((line) => (
                  <p key={line} className="flex items-start gap-2 text-[13px] text-zinc-300">
                    <Check size={15} className="mt-0.5 shrink-0 text-emerald-400" /> {line}
                  </p>
                ))}
              </div>
            </div>
            <div className="relative mt-10 flex items-center gap-2 rounded-xl border border-white/8 bg-white/[0.02] p-3 text-[11px] text-[var(--color-muted)]">
              <Lock size={13} className="mt-0.5 shrink-0 text-violet-300" />
              We only request <code className="text-violet-200">identify</code> and <code className="text-violet-200">guilds</code> — MELO can read which servers you belong to,
              never your messages or DMs.
            </div>
          </div>

          <div className="border-t border-white/5 p-7 sm:p-9 lg:border-l lg:border-t-0">
            <div className="flex items-center gap-2 lg:hidden">
              <BrandMark size={32} />
              <span className="text-base font-bold text-white">MELO</span>
            </div>
            <h1 className="mt-4 text-2xl font-bold tracking-tight text-white lg:mt-0">Sign in</h1>
            <p className="mt-1 text-sm text-[var(--color-muted)]">Use your Discord account to open your music space.</p>

            {error ? (
              <div className="mt-5 flex items-start gap-2 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2.5 text-xs leading-relaxed text-rose-200">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                {error}
              </div>
            ) : null}

            <a
              href={`/api/auth/login?next=${encodeURIComponent(next)}`}
              className="mt-6 flex w-full items-center justify-center gap-2.5 rounded-xl bg-[#5865F2] px-4 py-3 text-sm font-semibold text-white shadow-[0_18px_50px_-18px_rgba(88,101,242,0.9)] transition hover:brightness-110"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d="M20.317 4.369A19.79 19.79 0 0 0 15.885 3c-.2.36-.43.845-.588 1.232a18.27 18.27 0 0 0-5.594 0A12.6 12.6 0 0 0 9.11 3a19.74 19.74 0 0 0-4.432 1.369C1.845 8.966.92 13.44 1.383 17.85a19.9 19.9 0 0 0 5.993 3.05c.483-.66.914-1.36 1.284-2.096a12.9 12.9 0 0 1-2.02-.978c.17-.124.335-.254.495-.387a14.2 14.2 0 0 0 12.13 0c.16.133.326.263.495.387-.643.385-1.32.71-2.02.978.37.736.8 1.436 1.284 2.096a19.88 19.88 0 0 0 5.993-3.05c.545-5.11-.93-9.545-3.698-13.481ZM8.02 15.33c-1.182 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
              </svg>
              Continue with Discord
            </a>

            <div className="mt-5 flex items-start gap-2 text-[11px] leading-relaxed text-[var(--color-dim)]">
              <ShieldCheck size={13} className="mt-0.5 shrink-0 text-violet-300" />
              Sessions are signed cookies backed by a revocable database record. Signing out invalidates the session everywhere.
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-white/5 pt-4 text-[11px] text-[var(--color-dim)]">
              <span className="inline-flex items-center gap-1.5">
                <AudioLines size={12} className="text-violet-400" /> Audio engine online
              </span>
              <Link href="/" className="hover:text-violet-300">
                Back to home
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
