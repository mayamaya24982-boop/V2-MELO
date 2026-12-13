import {
  MOODS,
  buildTasteProfile,
  moodSeedCandidates,
  recommend,
  type MoodKey,
  type NormalizedTrack,
  type SeedCandidate
} from '@melo/shared';
import type { MeloDatabase } from '@melo/db';
import type { AudioGateway, ResolvedTrack } from '../music/gateway.js';
import type { Logger } from '../utils/logger.js';

/**
 * Music discovery service.
 *
 * Recommendations are built from the user's *real* history (queried from the
 * database) plus live searches. When history is thin we say so and fall back
 * to curated mood seeds — never invented listening data.
 */

export interface DiscoveryResult {
  recommendations: Array<{ track: ResolvedTrack; reason: string; title: string; author: string }>;
  basis: string;
  coldStart: boolean;
  mood?: MoodKey;
}

const CACHE_TTL_MS = 10 * 60_000;

export class DiscoveryService {
  constructor(
    private readonly db: MeloDatabase,
    private readonly gateway: AudioGateway,
    private readonly log: Logger
  ) {}

  private async userHistory(userId: string): Promise<Array<{ title: string; author: string }>> {
    return this.db.music.recommendationInput(userId, 80);
  }

  async forUser(userId: string, options: { mood?: MoodKey; limit?: number; seed?: NormalizedTrack } = {}): Promise<DiscoveryResult> {
    const limit = options.limit ?? 8;
    const cacheKey = `discover:${userId}:${options.mood ?? 'any'}:${options.seed?.key ?? 'none'}`;
    const cached = await this.db.cache.get<DiscoveryResult>(cacheKey).catch(() => null);
    if (cached) return cached;

    const history = await this.userHistory(userId);
    const profile = buildTasteProfile(history);
    const candidates: SeedCandidate[] = [];

    // 1. Seed searches: mood seeds and/or top artists the user actually played
    const queries: string[] = [];
    if (options.seed) {
      queries.push(`${options.seed.info.author} mix`, `${options.seed.info.title} similar`);
    } else if (options.mood) {
      const mood = MOODS[options.mood];
      candidates.push(...moodSeedCandidates(options.mood));
      queries.push(...mood.seeds.slice(0, 2));
    } else if (profile.topArtists.length) {
      queries.push(...profile.topArtists.slice(0, 2).map((a) => `${a.artist} mix`));
    } else {
      queries.push('melodic chill mix', 'popular music mix');
    }

    for (const query of queries) {
      try {
        const result = await this.gateway.search(query, { id: userId, username: 'MELO' });
        for (const track of result.tracks.slice(0, 10)) {
          candidates.push({
            title: track.info.title,
            author: track.info.author,
            genres: track.info.albumName ? [track.info.albumName] : [],
            origin: 'similar'
          });
        }
      } catch (error) {
        this.log.debug({ err: (error as Error).message, query }, 'discovery search failed');
      }
    }

    const external = await this.lazyResolve(candidates, userId);
    const ranked = recommend(
      external.map((c) => ({ title: c.track.info.title, author: c.track.info.author, origin: 'similar' as const })),
      history,
      { mood: options.mood, limit }
    );

    const recommendations = ranked.items.map((item) => {
      const resolved = external.find((c) => c.track.info.title === item.title && c.track.info.author === item.author);
      return {
        track: resolved!.track,
        reason: item.reason,
        title: item.title,
        author: item.author
      };
    }).filter((r) => Boolean(r.track));

    const result: DiscoveryResult = {
      recommendations,
      basis: ranked.basis,
      coldStart: ranked.coldStart,
      mood: options.mood
    };
    await this.db.cache.set(cacheKey, result, CACHE_TTL_MS).catch(() => undefined);
    return result;
  }

  /** Resolve recommendations into playable search results (one search per unique query). */
  private async lazyResolve(candidates: SeedCandidate[], userId: string): Promise<Array<{ track: ResolvedTrack; query: string }>> {
    const resolved: Array<{ track: ResolvedTrack; query: string }> = [];
    const seen = new Set<string>();
    for (const candidate of candidates.slice(0, 6)) {
      const query = `${candidate.title} ${candidate.author}`.trim();
      if (seen.has(query.toLowerCase())) continue;
      seen.add(query.toLowerCase());
      try {
        const result = await this.gateway.search(query, { id: userId, username: 'MELO' });
        const first = result.tracks[0];
        if (first) resolved.push({ track: first, query });
      } catch {
        // ignore individual query failures
      }
    }
    return resolved;
  }

  /** Similar tracks for the current track (used by autoplay & "more like this"). */
  async similar(track: NormalizedTrack, userId: string, limit = 5): Promise<ResolvedTrack[]> {
    const queries = [`${track.info.author} radio`, `songs like ${track.info.title}`, `${track.info.title} ${track.info.author}`];
    const tracks: ResolvedTrack[] = [];
    const seen = new Set<string>([track.key]);
    for (const query of queries) {
      try {
        const result = await this.gateway.search(query, { id: userId, username: 'MELO' });
        for (const candidate of result.tracks) {
          const key = `${candidate.info.sourceName}:${candidate.info.identifier}`;
          if (seen.has(key)) continue;
          seen.add(key);
          tracks.push(candidate);
          if (tracks.length >= limit) return tracks;
        }
      } catch {
        // continue with next query
      }
    }
    return tracks;
  }

  /** Mood mix: resolves mood seeds into audible tracks. */
  async moodMix(mood: MoodKey, userId: string, limit = 12): Promise<{ tracks: ResolvedTrack[]; basis: string }> {
    const def = MOODS[mood];
    const tracks: ResolvedTrack[] = [];
    const seen = new Set<string>();
    for (const seed of def.seeds) {
      if (tracks.length >= limit) break;
      try {
        const result = await this.gateway.search(seed, { id: userId, username: 'MELO' });
        for (const track of result.tracks) {
          const key = `${track.info.sourceName}:${track.info.identifier}`;
          if (seen.has(key)) continue;
          seen.add(key);
          tracks.push(track);
          if (tracks.length >= limit) break;
        }
      } catch (error) {
        this.log.debug({ err: (error as Error).message, seed }, 'mood seed failed');
      }
    }
    return { tracks, basis: `Curated ${def.label} seeds resolved live from your audio nodes.` };
  }
}
