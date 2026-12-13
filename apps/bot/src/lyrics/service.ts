import {
  LYRICS_MIN_SCORE,
  buildSearchParams,
  cleanTrackTitle,
  decodeLyricsEntities,
  parseLrc,
  parsePlainLyrics,
  scoreLyricsCandidate,
  type LyricLine,
  type LyricsResult
} from '@melo/shared';
import type { NormalizedTrack } from '@melo/shared';
import type { Logger } from '../utils/logger.js';

/**
 * Lyrics provider backed by LRCLIB (https://lrclib.net) — a free, open,
 * community lyrics database with no API key and explicit bot-friendly terms.
 * Also supports a local filesystem fallback for self-hosted deployments.
 */

export interface LyricsProvider {
  readonly name: string;
  getLyrics(input: { title: string; artist?: string; durationMs?: number; album?: string | null }): Promise<LyricsResult | null>;
  search?(query: string, limit?: number): Promise<Array<{ title: string; artist: string; album: string | null; durationMs: number | null; synced: boolean }>>;
}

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

export class LrclibProvider implements LyricsProvider {
  readonly name = 'LRCLIB';

  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
    private readonly log: Logger
  ) {}

  private async request(path: string): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await fetch(`${this.baseUrl}${path}`, {
        signal: controller.signal,
        headers: { 'User-Agent': 'MELO/1.0 (Discord music bot; +https://github.com)' }
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private toResult(record: LrclibRecord, provider: string): LyricsResult | null {
    const syncedLines = record.syncedLyrics ? parseLrc(record.syncedLyrics) : [];
    const plain = record.plainLyrics ? decodeLyricsEntities(record.plainLyrics) : null;
    const lines: LyricLine[] = syncedLines.length ? syncedLines : plain ? parsePlainLyrics(plain) : [];
    if (!lines.length) return null;
    return {
      id: String(record.id ?? `${record.artistName}-${record.trackName}`),
      title: record.trackName ?? 'Unknown',
      artist: record.artistName ?? 'Unknown',
      albumName: record.albumName ?? null,
      durationMs: record.duration ? record.duration * 1000 : null,
      synced: syncedLines.length > 0,
      lines,
      plain,
      provider,
      sourceUrl: `https://lrclib.net/search/${encodeURIComponent(`${record.trackName ?? ''} ${record.artistName ?? ''}`.trim())}`
    };
  }

  async getLyrics(input: { title: string; artist?: string; durationMs?: number; album?: string | null }): Promise<LyricsResult | null> {
    const params = buildSearchParams(input);
    if (input.durationMs && input.durationMs > 0) params.set('duration', String(Math.round(input.durationMs / 1000)));
    if (input.album) params.set('album_name', input.album);
    try {
      // 1. exact "get" endpoint when we have both artist and duration
      if (input.artist && input.durationMs) {
        const exact = await this.request(`/api/get?${params.toString()}`);
        if (exact.ok) {
          const record = (await exact.json()) as LrclibRecord;
          const result = this.toResult(record, this.name);
          if (result) return result;
        }
      }
      // 2. fuzzy search + scoring
      const searchParams = new URLSearchParams();
      searchParams.set('q', `${cleanTrackTitle(input.title)} ${input.artist ?? ''}`.trim());
      const response = await this.request(`/api/search?${searchParams.toString()}`);
      if (!response.ok) {
        this.log.warn({ status: response.status }, 'lyrics search failed');
        return null;
      }
      const records = (await response.json()) as LrclibRecord[];
      if (!Array.isArray(records) || !records.length) return null;
      const ranked = records
        .map((record) => ({ record, score: scoreLyricsCandidate(input, record) }))
        .sort((a, b) => b.score - a.score);
      const best = ranked[0];
      if (!best || best.score < LYRICS_MIN_SCORE) return null;
      return this.toResult(best.record, this.name);
    } catch (error) {
      this.log.debug({ err: (error as Error).message }, 'lyrics provider request failed');
      return null;
    }
  }

  async search(query: string, limit = 5): Promise<Array<{ title: string; artist: string; album: string | null; durationMs: number | null; synced: boolean }>> {
    try {
      const response = await this.request(`/api/search?q=${encodeURIComponent(query)}`);
      if (!response.ok) return [];
      const records = (await response.json()) as LrclibRecord[];
      return records.slice(0, limit).map((r) => ({
        title: r.trackName ?? 'Unknown',
        artist: r.artistName ?? 'Unknown',
        album: r.albumName ?? null,
        durationMs: r.duration ? r.duration * 1000 : null,
        synced: Boolean(r.syncedLyrics)
      }));
    } catch {
      return [];
    }
  }
}

export interface LyricsCache {
  get(trackKey: string): Promise<unknown | null>;
  set(trackKey: string, payload: unknown, provider: string): Promise<void>;
}

/** Coordinates provider + cache + track metadata cleanup. */
export class LyricsService {
  constructor(
    private readonly provider: LyricsProvider,
    private readonly cache: LyricsCache | null,
    private readonly log: Logger
  ) {}

  async forTrack(track: NormalizedTrack): Promise<LyricsResult | null> {
    const cacheKey = track.key;
    if (this.cache) {
      const cached = (await this.cache.get(cacheKey).catch(() => null)) as LyricsResult | null;
      if (cached) return cached;
    }
    const result = await this.provider.getLyrics({
      title: track.info.title,
      artist: track.info.author,
      durationMs: track.info.durationMs,
      album: track.info.albumName
    });
    if (result && this.cache) {
      await this.cache.set(cacheKey, result, this.provider.name).catch(() => undefined);
    } else if (!result) {
      this.log.debug({ track: track.info.title }, 'no lyrics found');
    }
    return result;
  }

  async search(query: string): Promise<Array<{ title: string; artist: string; album: string | null; durationMs: number | null; synced: boolean }>> {
    if (!this.provider.search) return [];
    return this.provider.search(query);
  }
}
