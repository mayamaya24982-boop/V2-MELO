import type { MeloDatabase } from '@melo/db';
import { trackKeyFromParts, type NormalizedTrack, type RequesterInfo } from '@melo/shared';
import type { Collector, SessionPersistState } from './engine.js';
import type { AudioGateway, ResolvedTrack } from './gateway.js';
import type { Logger } from '../utils/logger.js';

/**
 * Bridges the music engine to persistence + recommendations.
 * Keeps history writes fire-and-forget so playback is never blocked by DB I/O.
 */
export class DatabaseCollector implements Collector {
  private readonly autoplayHistory = new Map<string, Array<{ title: string; author: string }>>();

  /**
   * The database is either up or down; retrying every save and logging each
   * time produced a steady stream of bare `Invalid URL` lines. Report the
   * first failure and stay quiet until persistence works again.
   */
  private persistenceFailing = false;

  /** Single place that decides whether a persistence failure is worth logging. */
  private reportPersistFailure(error: unknown, action: string): void {
    if (this.persistenceFailing) return;
    this.persistenceFailing = true;
    const message = (error as Error).message;
    this.log.warn(
      {
        err: message,
        hint: /invalid url/i.test(message)
          ? 'DATABASE_URL cannot be parsed. Sessions, favourites, playlists and history are not being saved. Fix the variable and restart.'
          : 'Persistence is unavailable. Playback continues in memory only.'
      },
      `${action} failed (further persistence failures are not logged)`
    );
  }

  constructor(
    private readonly db: MeloDatabase,
    private readonly gateway: AudioGateway,
    private readonly log: Logger
  ) {}

  async saveHistory(entry: { guildId: string; track: NormalizedTrack; playedMs: number; completed: boolean }): Promise<void> {
    const requesterId = entry.track.requester?.id;
    // system tracks (autoplay/restore with no user) are not attributed to anyone
    if (!requesterId || requesterId === '0') return;
    if (entry.playedMs < 5000 && !entry.completed) return; // ignore instant skips
    await this.db.music
      .recordPlay({
        userId: requesterId,
        guildId: entry.guildId,
        trackKey: entry.track.key,
        title: entry.track.info.title,
        author: entry.track.info.author,
        identifier: entry.track.info.identifier,
        uri: entry.track.info.uri ?? null,
        coverUrl: entry.track.info.artworkUrl ?? null,
        durationMs: entry.track.info.durationMs,
        sourceName: entry.track.info.sourceName ?? null,
        playedMs: entry.playedMs,
        completed: entry.completed
      })
      .then(() => {
        this.persistenceFailing = false;
      })
      .catch((error) => this.reportPersistFailure(error, 'history write'));
  }

  async saveSession(guildId: string, state: SessionPersistState | null): Promise<void> {
    if (!state) {
      await this.db.sessions.clear(guildId).catch(() => undefined);
      return;
    }
    try {
      await this.db.sessions.save(guildId, state);
      this.persistenceFailing = false;
    } catch (error) {
      this.reportPersistFailure(error, 'session save');
    }
  }

  async loadSession(guildId: string): Promise<SessionPersistState | null> {
    const raw = (await this.db.sessions.load(guildId).catch(() => null)) as SessionPersistState | null;
    return raw;
  }

  addAutoplayHistory(userId: string, title: string, author: string): void {
    const list = this.autoplayHistory.get(userId) ?? [];
    list.unshift({ title, author });
    if (list.length > 40) list.pop();
    this.autoplayHistory.set(userId, list);
  }

  /** Autoplay uses real "related" search results from the configured sources. */
  async searchRelated(track: NormalizedTrack, requester: RequesterInfo): Promise<ResolvedTrack[]> {
    const queries = [
      `${track.info.author} radio`,
      `songs like ${track.info.title} ${track.info.author}`,
      `${track.info.author} mix`
    ];
    for (const query of queries) {
      try {
        const result = await this.gateway.search(query, { id: requester.id, username: requester.username });
        const filtered = result.tracks.filter((candidate) => {
          const key = trackKeyFromParts({ identifier: candidate.info.identifier, sourceName: candidate.info.sourceName, uri: candidate.info.uri });
          if (key === track.key) return false;
          if (candidate.info.durationMs > 0 && candidate.info.durationMs < 45_000) return false;
          if (candidate.info.durationMs > 15 * 60_000) return false;
          return true;
        });
        if (filtered.length) return filtered;
      } catch (error) {
        this.log.debug({ err: (error as Error).message, query }, 'autoplay related search failed');
      }
    }
    return [];
  }
}
