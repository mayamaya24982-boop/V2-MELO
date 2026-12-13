import type { AddTracksOptions, AudioGateway, JoinOptions, PlayOptions, ResolvedTrack, SearchOutcome } from '../../apps/bot/src/music/gateway.js';
import type { FilterConfig, NormalizedTrack, RepeatModeValue } from '@melo/shared';
import { trackKey } from '@melo/shared';

/** Deterministic in-memory replacement for Lavalink used by engine tests. */
export class FakeGateway implements AudioGateway {
  current: { track: ResolvedTrack; requester: import('@melo/shared').RequesterInfo | null } | null = null;

  queue: ResolvedTrack[] = [];

  joined = new Map<string, string>();

  paused = false;

  positionMs = 0;

  volume = 100;

  repeat: RepeatModeValue = 'off';

  filters: FilterConfig | null = null;

  catalog: ResolvedTrack[] = [];

  searchCalls: string[] = [];

  async search(query: string): Promise<SearchOutcome> {
    this.searchCalls.push(query);
    if (query.startsWith('all:')) return { tracks: [...this.catalog], sourceName: 'fake' };
    const matches = this.catalog.filter((t) => `${t.info.title} ${t.info.author}`.toLowerCase().includes(query.toLowerCase()));
    return { tracks: matches, sourceName: 'fake' };
  }

  async join(options: JoinOptions): Promise<void> {
    this.joined.set(options.guildId, options.voiceChannelId);
  }

  async leave(guildId: string): Promise<void> {
    this.joined.delete(guildId);
    this.current = null;
    this.queue = [];
  }

  async playNow(_guildId: string, track: ResolvedTrack, options: PlayOptions = {}): Promise<void> {
    if (this.current) this.queue.unshift(this.current.track);
    this.current = { track, requester: options.requester ?? null };
    this.positionMs = options.startMs ?? 0;
    this.paused = options.pause ?? false;
  }

  async addTracks(_guildId: string, tracks: ResolvedTrack[], options: AddTracksOptions = {}): Promise<void> {
    const at = options.index ?? this.queue.length;
    this.queue.splice(at, 0, ...tracks);
  }

  async pause(): Promise<boolean> {
    if (this.paused || !this.current) return false;
    this.paused = true;
    return true;
  }

  async resume(): Promise<boolean> {
    if (!this.paused) return false;
    this.paused = false;
    return true;
  }

  async seek(_guildId: string, positionMs: number): Promise<void> {
    this.positionMs = positionMs;
  }

  async stop(): Promise<void> {
    this.current = null;
    this.queue = [];
    this.paused = false;
    this.positionMs = 0;
  }

  async skip(_guildId: string, toIndex?: number): Promise<boolean> {
    if (typeof toIndex === 'number') {
      const target = this.queue[toIndex];
      if (!target) return false;
      if (this.current) this.queue.unshift(this.current.track);
      this.queue.splice(toIndex, 1);
      this.current = { track: target, requester: null };
      this.positionMs = 0;
      return true;
    }
    const next = this.queue.shift();
    this.current = next ? { track: next, requester: null } : null;
    this.positionMs = 0;
    return Boolean(next);
  }

  async setVolume(_guildId: string, volume: number): Promise<void> {
    this.volume = volume;
  }

  async setRepeat(_guildId: string, mode: RepeatModeValue): Promise<void> {
    this.repeat = mode;
  }

  getRepeat(): RepeatModeValue {
    return this.repeat;
  }

  async shuffle(): Promise<number> {
    this.queue.reverse();
    return this.queue.length;
  }

  async removeTrack(_guildId: string, index: number): Promise<NormalizedTrack | null> {
    const [removed] = this.queue.splice(index, 1);
    return removed
      ? { encoded: removed.encoded, info: removed.info, requester: null, key: trackKey(removed.info) }
      : null;
  }

  async moveTrack(_guildId: string, from: number, to: number): Promise<boolean> {
    if (from < 0 || from >= this.queue.length) return false;
    const [moved] = this.queue.splice(from, 1);
    this.queue.splice(Math.min(to, this.queue.length), 0, moved!);
    return true;
  }

  async clearQueue(): Promise<number> {
    const size = this.queue.length;
    this.queue = [];
    return size;
  }

  async setFilters(_guildId: string, config: FilterConfig): Promise<void> {
    this.filters = config;
  }

  async getPosition(): Promise<number> {
    return this.positionMs;
  }

  async isPlaying(): Promise<boolean> {
    return Boolean(this.current);
  }

  async isPaused(): Promise<boolean> {
    return this.paused;
  }

  async currentTrack(): Promise<NormalizedTrack | null> {
    if (!this.current) return null;
    return {
      encoded: this.current.track.encoded,
      info: this.current.track.info,
      requester: this.current.requester,
      key: trackKey(this.current.track.info)
    };
  }

  async queueLength(): Promise<number> {
    return this.queue.length;
  }

  async nodeHealth(): Promise<Array<{ id: string; connected: boolean; players: number; pingMs: number | null }>> {
    return [{ id: 'fake', connected: true, players: this.current ? 1 : 0, pingMs: 1 }];
  }
}

/** Replace the catalog for search testing. */
export function setCatalog(gateway: FakeGateway, tracks: ResolvedTrack[]): void {
  gateway.catalog = tracks;
}

export function makeTrack(id: string, title: string, author = 'Artist', durationMs = 200_000): ResolvedTrack {
  return {
    encoded: `encoded-${id}`,
    info: {
      identifier: id,
      title,
      author,
      durationMs,
      uri: `https://example.com/${id}`,
      artworkUrl: `https://example.com/${id}.jpg`,
      sourceName: 'youtube'
    }
  };
}
