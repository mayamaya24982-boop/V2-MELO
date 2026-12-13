import { NextResponse } from 'next/server';
import { destroySession, SESSION_COOKIE } from '@/lib/auth';
import { getEnv } from '@/lib/env';

/** Ends the session server-side (revokes the row) and clears the cookie. */
async function logout(): Promise<NextResponse> {
  await destroySession().catch(() => undefined);
  let target = '/';
  try {
    target = `${getEnv().PUBLIC_URL}/`;
  } catch {
    target = '/';
  }
  const response = NextResponse.redirect(target, 303);
  response.cookies.delete(SESSION_COOKIE);
  return response;
}

export async function POST(): Promise<NextResponse> {
  return logout();
}

export async function GET(): Promise<NextResponse> {
  return logout();
}
