/** Time + number formatting shared by bot embeds and dashboard. */

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '--:--';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${minutes}:${pad(seconds)}`;
}

/** Compact duration for totals: "1h 32m", "24s", "3m 07s". */
export function formatDurationShort(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return '0s';
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  return `${seconds}s`;
}

export interface ProgressBarOptions {
  size?: number;
  filled?: string;
  empty?: string;
  indicator?: string;
}

/** Visual progress bar with a circular knob, e.g. ▬▬▬🔘▬▬▬▬ */
export function progressBar(positionMs: number, durationMs: number, options: ProgressBarOptions = {}): string {
  const size = Math.max(5, options.size ?? 18);
  const filledChar = options.filled ?? '▬';
  const emptyChar = options.empty ?? '▬';
  const knob = options.indicator ?? '🔘';
  if (!durationMs || durationMs <= 0) {
    return filledChar.repeat(Math.max(0, Math.floor(size / 2) - 1)) + knob + emptyChar.repeat(Math.ceil(size / 2));
  }
  const ratio = Math.min(1, Math.max(0, positionMs / durationMs));
  const knobIndex = Math.min(size - 1, Math.round(ratio * (size - 1)));
  const before = filledChar.repeat(knobIndex);
  const after = emptyChar.repeat(size - 1 - knobIndex);
  return `${before}${knob}${after}`;
}

/** Linear volume bar (0..100). */
export function volumeBar(volume: number, size = 10): string {
  const ratio = Math.min(1, Math.max(0, volume / 100));
  const filled = Math.round(ratio * size);
  return '█'.repeat(filled) + '░'.repeat(size - filled);
}

export function formatPercent(ratio: number): string {
  return `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`;
}

/** Truncate for display. Missing values become empty text, never a throw. */
export function truncate(text: string | null | undefined, max: number): string {
  const value = text === null || text === undefined ? '' : String(text);
  if (value.length <= max) return value;
  if (max <= 1) return value.slice(0, max);
  return `${value.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Escape Discord markdown so user-supplied text cannot break formatting.
 *
 * Deliberately accepts anything: this guards *display*, so a missing field
 * must degrade to empty text rather than throw. It used to be typed `string`
 * and called `.replace` directly, which meant `undefined` — an absent
 * `requester.username` coming back from Lavalink `userData` — threw
 * `Cannot read properties of undefined (reading 'replace')` and failed the
 * whole command.
 */
export function escapeMarkdown(text: string | null | undefined): string {
  if (text === null || text === undefined) return '';
  return String(text).replace(/([\\`*_{}[\]()#+\-.!|>~])/g, '\\$1');
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat('en-US').format(Math.round(n));
}

/** "2m ago" style relative time. */
export function timeAgo(timestampMs: number, now = Date.now()): string {
  const diff = Math.max(0, now - timestampMs);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

export function isUrl(input: string): boolean {
  try {
    const url = new URL(input);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Strip tracking params from YouTube/Spotify links before resolving. */
export function cleanTrackUrl(input: string): string {
  try {
    const url = new URL(input.trim());
    const junk = ['si', 'feature', 'fbclid', 'gclid', 'utm_source', 'utm_medium', 'utm_campaign', 't', 'pp'];
    junk.forEach((k) => url.searchParams.delete(k));
    return url.toString();
  } catch {
    return input.trim();
  }
}

/** Detect the source of a URL for display + validation. */
export function detectSource(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtu.be') {
      return host === 'music.youtube.com' ? 'youtubemusic' : 'youtube';
    }
    if (host.endsWith('soundcloud.com')) return 'soundcloud';
    if (host === 'open.spotify.com') return 'spotify';
    if (host.endsWith('bandcamp.com')) return 'bandcamp';
    if (host === 'twitch.tv') return 'twitch';
    return 'http';
  } catch {
    return 'search';
  }
}

/** Validate a hex colour and normalise to #RRGGBB. */
export function normalizeHexColor(input: string): string | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(input.trim());
  return m ? `#${m[1]!.toLowerCase()}` : null;
}

export function hexToInt(hex: string): number {
  return Number.parseInt(hex.replace('#', ''), 16);
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
