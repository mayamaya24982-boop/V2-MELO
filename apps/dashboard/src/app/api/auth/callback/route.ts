import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getEnv } from '@/lib/env';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth';
import { getDb } from '@/lib/db';

/**
 * Discord OAuth2 callback.
 * Exchanges the code, reads the authenticated user, creates the session.
 */
export async function GET(request: Request) {
  const env = getEnv();
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const store = await cookies();
  const storedState = store.get('melo_oauth_state')?.value ?? '';
  const [expectedState, nextPath] = storedState.split('|');
  const redirectTo = nextPath && nextPath.startsWith('/') ? nextPath : '/dashboard';

  if (!code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(`${env.PUBLIC_URL}/login?error=invalid_state`);
  }
  if (!env.DISCORD_CLIENT_SECRET) {
    return NextResponse.redirect(`${env.PUBLIC_URL}/login?error=oauth_not_configured`);
  }

  try {
    const tokenResponse = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.DISCORD_CLIENT_ID,
        client_secret: env.DISCORD_CLIENT_SECRET,
        grant_type: 'authorization_code',
        code,
        redirect_uri: `${env.PUBLIC_URL}/api/auth/callback`
      })
    });
    if (!tokenResponse.ok) {
      return NextResponse.redirect(`${env.PUBLIC_URL}/login?error=token_exchange`);
    }
    const token = (await tokenResponse.json()) as { access_token: string };
    const userResponse = await fetch('https://discord.com/api/users/@me', {
      headers: { authorization: `Bearer ${token.access_token}` }
    });
    if (!userResponse.ok) {
      return NextResponse.redirect(`${env.PUBLIC_URL}/login?error=profile_fetch`);
    }
    const profile = (await userResponse.json()) as {
      id: string;
      username: string;
      global_name?: string | null;
      avatar: string | null;
    };
    const db = getDb();
    const existing = await db.users.get(profile.id);
    const session = await createSession(
      {
        id: profile.id,
        username: profile.username,
        displayName: profile.global_name ?? profile.username,
        avatar: profile.avatar,
        isPremium: existing?.isPremium ?? false
      },
      request.headers.get('user-agent') ?? undefined
    );
    const response = NextResponse.redirect(`${env.PUBLIC_URL}${redirectTo}`);
    response.cookies.set(SESSION_COOKIE, session.token, sessionCookieOptions());
    response.cookies.delete('melo_oauth_state');
    return response;
  } catch (error) {
    console.error('[auth] callback failed', error);
    return NextResponse.redirect(`${env.PUBLIC_URL}/login?error=unknown`);
  }
}
