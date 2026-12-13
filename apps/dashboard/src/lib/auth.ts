import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { randomBytes } from 'node:crypto';
import { getEnv } from './env';
import { getDb } from './db';

/**
 * Dashboard authentication.
 *
 * 1. User hits /api/auth/login → Discord OAuth2 (identify + guilds).
 * 2. Callback exchanges the code, upserts the user, creates a revocable
 *    server-side session row and sets an encrypted JWT cookie.
 * 3. Every API route validates the cookie *and* the session row (revocation).
 *
 * Secrets never reach the browser; the bot never sees user tokens.
 */

export const SESSION_COOKIE = 'melo_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  avatar: string | null;
  isPremium: boolean;
  sessionId: string;
}

function secretKey(): Uint8Array {
  return new TextEncoder().encode(getEnv().SESSION_SECRET);
}

export async function createSession(user: { id: string; username: string; displayName: string; avatar: string | null; isPremium: boolean }, userAgent?: string): Promise<{ token: string; sessionId: string }> {
  const sessionId = randomBytes(24).toString('hex');
  const db = getDb();
  await db.users.upsert({ id: user.id, username: user.username, globalName: user.displayName, avatarHash: user.avatar });
  await db.dashboardSessions.create({ id: sessionId, userId: user.id, userAgent: userAgent ?? null, expiresAt: new Date(Date.now() + SESSION_TTL_MS) });
  const token = await new SignJWT({
    sub: user.id,
    username: user.username,
    displayName: user.displayName,
    avatar: user.avatar,
    isPremium: user.isPremium,
    sid: sessionId
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('30d')
    .setIssuer('melo-dashboard')
    .sign(secretKey());
  return { token, sessionId };
}

export async function verifySessionToken(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { issuer: 'melo-dashboard' });
    const sessionId = String(payload.sid ?? '');
    if (!sessionId) return null;
    const db = getDb();
    const userId = await db.dashboardSessions.touch(sessionId, new Date(Date.now() + SESSION_TTL_MS)).catch(() => null);
    if (!userId) return null;
    return {
      id: userId,
      username: String(payload.username ?? ''),
      displayName: String(payload.displayName ?? payload.username ?? ''),
      avatar: (payload.avatar as string | null) ?? null,
      isPremium: Boolean(payload.isPremium),
      sessionId
    };
  } catch {
    return null;
  }
}

export async function getSession(): Promise<SessionUser | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    const user = await verifySessionToken(token);
    if (user) await getDb().dashboardSessions.delete(user.sessionId).catch(() => undefined);
  }
  store.delete(SESSION_COOKIE);
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: getEnv().NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_MS / 1000
  };
}

export function avatarUrl(userId: string, avatar: string | null, size = 128): string | null {
  if (!avatar) return null;
  const ext = avatar.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${userId}/${avatar}.${ext}?size=${size}`;
}

export function requireSessionShape(token: string | undefined): boolean {
  return Boolean(token && token.split('.').length === 3);
}
