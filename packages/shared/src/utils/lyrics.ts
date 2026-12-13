/**
 * Lyrics parsing + matching helpers.
 *
 * Providers are pluggable; MELO ships LRCLIB (open, community lyrics database,
 * no key required) plus a local-file fallback. All parsing happens here so it
 * is fully unit-testable without network access.
 */

export interface LyricLine {
  /** milliseconds from track start */
  timeMs: number;
  text: string;
}

export interface LyricsResult {
  id: string;
  title: string;
  artist: string;
  albumName?: string | null;
  durationMs?: number | null;
  synced: boolean;
  lines: LyricLine[];
  plain?: string | null;
  provider: string;
  sourceUrl?: string | null;
}

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

/** Parse an LRC document into sorted lyric lines. Returns [] for plain text. */
export function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const rawLine of lrc.split(/\r?\n/)) {
    TIME_TAG.lastIndex = 0;
    const stamps: number[] = [];
    let match: RegExpExecArray | null;
    let lastIndex = 0;
    while ((match = TIME_TAG.exec(rawLine)) !== null) {
      const minutes = Number(match[1] ?? 0);
      const seconds = Number(match[2] ?? 0);
      const fractionRaw = match[3] ?? '0';
      const fraction = Number(fractionRaw.padEnd(3, '0').slice(0, 3));
      stamps.push(minutes * 60_000 + seconds * 1000 + fraction);
      lastIndex = TIME_TAG.lastIndex;
    }
    if (stamps.length === 0) continue;
    const text = rawLine.slice(lastIndex).trim();
    for (const timeMs of stamps) {
      lines.push({ timeMs, text });
    }
  }
  lines.sort((a, b) => a.timeMs - b.timeMs);
  // strip empty lead-in lines produced by synced metadata-only tags
  return lines.filter((l, i) => l.text.length > 0 || i > 0);
}

/** Convert plain unsynced lyrics into lines without timestamps. */
export function parsePlainLyrics(plain: string): LyricLine[] {
  return plain
    .split(/\r?\n/)
    .map((text) => text.trim())
    .filter((text) => text.length > 0)
    .map((text) => ({ timeMs: -1, text }));
}

/** Decode HTML entities some providers escape into plain text. */
export function decodeLyricsEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '');
}

/**
 * Remove common YouTube noise from titles so lyrics lookup succeeds:
 * "(Official Video)", "[Lyrics]", "feat. X", "| 4K", etc.
 */
export function cleanTrackTitle(title: string): string {
  let out = title;
  out = out.replace(/\s*[([][^)\]]*(official|lyric|video|audio|visualizer|4k|hd|mv|m\/v|explicit|clean|remaster|live|performance|color coded)[^)\]]*[)\]]/gi, '');
  out = out.replace(/\s*[|｜].*$/g, '');
  out = out.replace(/\s*[-–—]\s*(official|lyrics?|video|audio|visuali[sz]er).*$/gi, '');
  out = out.replace(/\s+/g, ' ').trim();
  return out || title;
}

/** Remove "feat. Artist" + trailing topic-suffix from artist names. */
export function cleanArtistName(author: string): string {
  return author
    .replace(/\s*[-–—]\s*topic$/i, '')
    .replace(/\s*(feat|ft)\.?\s+.*$/i, '')
    .replace(/\s*,\s*.*$/, '')
    .trim();
}

export interface LyricsSearchInput {
  title: string;
  artist?: string;
  durationMs?: number;
}

export function buildSearchParams(input: LyricsSearchInput): URLSearchParams {
  const params = new URLSearchParams();
  params.set('track_name', cleanTrackTitle(input.title));
  if (input.artist) params.set('artist_name', cleanArtistName(input.artist));
  return params;
}

/**
 * Score a candidate against the requested track so we return the *right*
 * lyrics — title match dominates, duration closeness breaks ties.
 * Range 0..1.
 */
export function scoreLyricsCandidate(
  input: LyricsSearchInput,
  candidate: { trackName?: string | null; artistName?: string | null; duration?: number | null; instrumental?: boolean; plainLyrics?: string | null }
): number {
  if (candidate.instrumental) return 0;
  if ((candidate.plainLyrics ?? '').trim().length < 10) return 0;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const wantTitle = norm(cleanTrackTitle(input.title));
  const gotTitle = norm(candidate.trackName ?? '');
  let score = 0;
  if (wantTitle && gotTitle) {
    if (wantTitle === gotTitle) score += 0.6;
    else if (gotTitle.includes(wantTitle) || wantTitle.includes(gotTitle)) score += 0.45;
    else {
      const a = new Set(wantTitle.split(''));
      const b = new Set(gotTitle.split(''));
      const overlap = [...a].filter((c) => b.has(c)).length / Math.max(a.size, b.size);
      score += overlap * 0.25;
    }
  }
  if (input.artist && candidate.artistName) {
    const wantArtist = norm(cleanArtistName(input.artist));
    const gotArtist = norm(candidate.artistName);
    if (wantArtist && gotArtist && (gotArtist.includes(wantArtist) || wantArtist.includes(gotArtist))) score += 0.3;
  }
  if (input.durationMs && candidate.duration) {
    const deltaSec = Math.abs(input.durationMs / 1000 - candidate.duration);
    score += deltaSec <= 2 ? 0.1 : deltaSec <= 8 ? 0.05 : 0;
  }
  return Math.min(1, score);
}

export const LYRICS_MIN_SCORE = 0.45;

/** Pick the currently active synced line for a playback position. */
export function activeLyricIndex(lines: LyricLine[], positionMs: number): number {
  if (!lines.length || lines[0]!.timeMs < 0) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const line = lines[mid]!;
    if (line.timeMs <= positionMs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

/** Render lyrics as a paged block for embeds (±lines around the active one). */
export function lyricsWindow(lines: LyricLine[], centerIndex: number, size = 9): LyricLine[] {
  if (lines.length <= size) return lines;
  const start = Math.max(0, Math.min(lines.length - size, centerIndex - Math.floor(size / 2)));
  return lines.slice(start, start + size);
}

export function formatTimestamp(ms: number): string {
  if (ms < 0) return '[--:--]';
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `[${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}]`;
}
