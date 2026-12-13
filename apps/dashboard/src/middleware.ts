import { NextResponse, type NextRequest } from 'next/server';

/**
 * Edge guard: pages under the app require a session cookie.
 *
 * Signature verification + revocation happen in the Node runtime (`getSession`)
 * because `jose` and `pg` are not both available on the edge. This middleware is
 * therefore a *fast redirect* only — it never authorises data access, it just
 * avoids rendering a shell for anonymous visitors.
 */

const PROTECTED = [
  '/dashboard',
  '/player',
  '/queue',
  '/playlists',
  '/equalizer',
  '/studio',
  '/lyrics',
  '/discovery',
  '/history',
  '/stats',
  '/search',
  '/profile',
  '/servers',
  '/settings',
  '/premium',
  '/developer'
];

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isProtected = PROTECTED.some((route) => pathname === route || pathname.startsWith(`${route}/`));
  if (!isProtected) return NextResponse.next();
  const token = request.cookies.get('melo_session')?.value;
  if (token && token.split('.').length === 3) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = '/login';
  url.search = `?next=${encodeURIComponent(`${pathname}${search}`)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|artwork).*)']
};
