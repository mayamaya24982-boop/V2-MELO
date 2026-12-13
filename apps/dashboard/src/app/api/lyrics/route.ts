import { z } from 'zod';
import { cleanTrackTitle } from '@melo/shared';
import { json, handler, requireUser, parseBody } from '@/lib/http';
import { getDb } from '@/lib/db';

/**
 * Lyrics via LRCLIB (open, no API key, bot-friendly terms).
 *
 * LRCLIB has no official public CORS-friendly API contract for third-party
 * browsers, so lookups happen server-side, are cached in Postgres and
 * rate-limited by HTTP caching. MELO never invents lyrics.
 */

const LRCLIB = 'https://lrclib.net/api';
const USER_AGENT = 'MELO/1.0 (Discord music bot; https://github.com/mayamaya24982-boop/V2-MELO)';

interface LrclibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string | null;
  duration?: number | null;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

function parseLrc(lrc: string): Array<{ timeMs: number; text: string }> {
  const lines: Array<{ timeMs: number; text: string }> = [];
  for (const raw of lrc.split(/\r?\n/)) {
    TIME_TAG.lastIndex = 0;
    const stamps: number[] = [];
    let match: RegExpExecArray | null;
    let end = 0;
    while ((match = TIME_TAG.exec(raw)) !== null) {
      const minutes = Number(match[1] ?? 0);
      const seconds = Number(match[2] ?? 0);
      const fraction = Number((match[3] ?? '0').padEnd(3, '0').slice(0, 3));
      stamps.push(minutes * 60_000 + seconds * 1000 + fraction);
      end = TIME_TAG.lastIndex;
    }
    if (!stamps.length) continue;
    const text = raw.slice(end).trim();
    for (const timeMs of stamps) lines.push({ timeMs, text });
  }
  return lines.sort((a, b) => a.timeMs - b.timeMs).filter((line, index) => line.text.length > 0 || index > 0);
}

function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

async function lrclibGet(path: string, signal: AbortSignal): Promise<LrclibRecord | null> {
  const response = await fetch(`${LRCLIB}${path}`, { signal, headers: { 'user-agent': USER_AGENT, accept: 'application/json' } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`LRCLIB responded ${response.status}`);
  return (await response.json()) as LrclibRecord;
}

function toResult(record: LrclibRecord) {
  const synced = record.syncedLyrics ? parseLrc(record.syncedLyrics) : [];
  const plainText = record.plainLyrics ? decodeEntities(record.plainLyrics) : null;
  const plainLines = plainText
    ? plainText
        .split(/\r?\n/)
        .map((text) => ({ timeMs: -1, text: text.trim() }))
        .filter((line) => line.text.length > 0)
    : [];
  const lines = synced.length ? synced : plainLines;
  if (!lines.length) return null;
  return {
    id: String(record.id ?? `${record.artistName}:${record.trackName}`),
    title: record.trackName ?? 'Unknown title',
    artist: record.artistName ?? 'Unknown artist',
    albumName: record.albumName ?? null,
    durationMs: record.duration ? record.duration * 1000 : null,
    instrumental: record.instrumental === true,
    synced: synced.length > 0,
    lines,
    provider: 'LRCLIB',
    sourceUrl: `https://lrclib.net/search/${encodeURIComponent(`${record.trackName ?? ''} ${record.artistName ?? ''}`.trim())}`
  };
}

const lookupSchema = z.object({
  title: z.string().min(1).max(200),
  artist: z.string().max(200).optional(),
  durationMs: z.number().int().min(0).optional(),
  album: z.string().max(200).nullable().optional()
});

async function lookup(url: URL) {

  const title = url.searchParams.get('title');
  if (!title) return json({ lyrics: null, reason: 'title_required' });
  const parsed = lookupSchema.safeParse({
    title,
    artist: url.searchParams.get('artist') ?? undefined,
    durationMs: Number(url.searchParams.get('durationMs') ?? 0) || undefined,
    album: url.searchParams.get('album')
  });
  if (!parsed.success) return json({ lyrics: null, reason: 'invalid_query' });

  const cleanTitle = cleanTrackTitle(parsed.data.title);
  const cacheKey = `lyrics:${cleanTitle.toLowerCase()}:${(parsed.data.artist ?? '').toLowerCase()}`;
  const db = getDb();
  const cached = await db.cache.get<ReturnType<typeof toResult> & { notFound?: boolean }>(cacheKey).catch(() => null);
  if (cached) return json({ lyrics: cached.notFound ? null : cached, cached: true, reason: cached.notFound ? 'not_found' : undefined });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    let record: LrclibRecord | null = null;
    if (parsed.data.artist) {
      const params = new URLSearchParams({ track_name: cleanTitle, artist_name: parsed.data.artist });
      if (parsed.data.album) params.set('album_name', parsed.data.album);
      if (parsed.data.durationMs) params.set('duration', String(Math.round(parsed.data.durationMs / 1000)));
      record = await lrclibGet(`/get?${params.toString()}`, controller.signal);
    }
    if (!record) {
      const search = await fetch(`${LRCLIB}/search?${new URLSearchParams({ q: `${cleanTitle} ${parsed.data.artist ?? ''}`.trim() }).toString()}`, {
        signal: controller.signal,
        headers: { 'user-agent': USER_AGENT, accept: 'application/json' }
      });
      if (search.ok) {
        const list = (await search.json()) as LrclibRecord[];
        const wanted = parsed.data.durationMs ? parsed.data.durationMs / 1000 : null;
        const ranked = list
          .filter((item) => item.syncedLyrics || item.plainLyrics)
          .sort((a, b) => {
            const diff = (r: LrclibRecord) => (wanted && r.duration ? Math.abs(r.duration - wanted) : 999);
            return diff(a) - diff(b) || (b.syncedLyrics ? 1 : 0) - (a.syncedLyrics ? 1 : 0);
          });
        record = ranked[0] ?? null;
      }
    }
    const result = record ? toResult(record) : null;
    await db.cache.set(cacheKey, result ?? { notFound: true }, 6 * 60 * 60 * 1000).catch(() => undefined);
    return json({ lyrics: result, reason: result ? undefined : 'not_found' });
  } catch (error) {
    const aborted = (error as Error).name === 'AbortError';
    return json({ lyrics: null, reason: aborted ? 'timeout' : 'provider_error' }, aborted ? 504 : 502);
  } finally {
    clearTimeout(timer);
  }
}

/** GET /api/lyrics?title=…&artist=…&durationMs=… */
export const GET = handler(async (request) => {
  await requireUser();
  return lookup(new URL(request.url));
});

/** POST /api/lyrics — same lookup with a JSON body (used by the player view). */
export const POST = handler(async (request) => {
  await requireUser();
  const body = await parseBody(request, lookupSchema);
  const url = new URL('/api/lyrics', request.url);
  url.searchParams.set('title', body.title);
  if (body.artist) url.searchParams.set('artist', body.artist);
  if (body.durationMs) url.searchParams.set('durationMs', String(body.durationMs));
  return lookup(url);
});
