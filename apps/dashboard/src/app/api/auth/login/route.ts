import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { getEnv } from '@/lib/env';

/**
 * Starts Discord OAuth2. The `state` is stored in an httpOnly cookie and
 * verified on callback to prevent CSRF.
 */
export async function GET(request: Request) {
  const env = getEnv();
  if (!env.DISCORD_CLIENT_SECRET) {
    return NextResponse.redirect(`${env.PUBLIC_URL}/login?error=oauth_not_configured`);
  }
  const state = randomBytes(24).toString('hex');
  const scopes = ['identify', 'guilds', 'guilds.join'];
  const params = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    response_type: 'code',
    redirect_uri: `${env.PUBLIC_URL}/api/auth/callback`,
    scope: scopes.join(' '),
    state,
    prompt: 'consent'
  });
  const url = new URL(request.url);
  const next = url.searchParams.get('next') ?? '/dashboard';
  const response = NextResponse.redirect(`https://discord.com/oauth2/authorize?${params.toString()}`);
  response.cookies.set('melo_oauth_state', `${state}|${next}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: 600
  });
  return response;
}
