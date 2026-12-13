import type { FilterConfig, NormalizedTrack, RepeatModeValue } from '@melo/shared';

/**
 * The audio gateway boundary.
 *
 * The music engine (queue logic, fairness, autoplay, session persistence,
 * controls) is written against this interface only. `LavalinkGateway` wires it
 * to a real Lavalink v4 node; tests use an in-memory fake, so *every* queue
 * behaviour is verifiable without a voice connection.
 */

export interface ResolvedTrack {
  encoded: string | null;
  info: {
    identifier: string;
    title: string;
    author: string;
    durationMs: number;
    uri?: string | null;
    artworkUrl?: string | null;
    albumName?: string | null;
    isrc?: string | null;
    sourceName?: string | null;
    isStream?: boolean;
  };
}

export interface SearchOutcome {
  tracks: ResolvedTrack[];
  playlistName?: string | null;
  sourceName: string;
}

export interface JoinOptions {
  guildId: string;
  voiceChannelId: string;
  textChannelId?: string | null;
  selfDeaf?: boolean;
  selfMute?: boolean;
}

export interface PlayOptions {
  startMs?: number;
  pause?: boolean;
  /** requester stamped onto the first track */
  requester?: { id: string; username: string } | null;
}

export interface AddTracksOptions {
  /** insertion index in the upcoming queue */
  index?: number;
  requester?: { id: string; username: string } | null;
}

export interface RepeatSetting {
  mode: RepeatModeValue;
}

export interface AudioGateway {
  /** Resolve a URL or a search query into playable tracks. */
  search(query: string, requester: { id: string; username: string }): Promise<SearchOutcome>;

  join(options: JoinOptions): Promise<void>;

  leave(guildId: string): Promise<void>;

  playNow(guildId: string, track: ResolvedTrack, options?: PlayOptions): Promise<void>;

  /** Append resolved tracks (or insert at index) to the queue. */
  addTracks(guildId: string, tracks: ResolvedTrack[], options?: AddTracksOptions): Promise<void>;

  pause(guildId: string): Promise<boolean>;

  resume(guildId: string): Promise<boolean>;

  seek(guildId: string, positionMs: number): Promise<void>;

  stop(guildId: string, options?: { clearQueue?: boolean }): Promise<void>;

  /** Skip current track. `toIndex` optionally jumps to a queue position (0-based). */
  skip(guildId: string, toIndex?: number): Promise<boolean>;

  /** Play the previously stored track, using a stack provided by the engine. */
  setVolume(guildId: string, volume: number): Promise<void>;

  setRepeat(guildId: string, mode: RepeatModeValue): Promise<void>;

  getRepeat(guildId: string): Promise<RepeatModeValue> | RepeatModeValue;

  shuffle(guildId: string): Promise<number>;

  removeTrack(guildId: string, index: number): Promise<NormalizedTrack | null>;

  moveTrack(guildId: string, from: number, to: number): Promise<boolean>;

  clearQueue(guildId: string): Promise<number>;

  setFilters(guildId: string, config: FilterConfig): Promise<void>;

  getPosition(guildId: string): Promise<number>;

  isPlaying(guildId: string): Promise<boolean>;

  isPaused(guildId: string): Promise<boolean>;

  currentTrack(guildId: string): Promise<NormalizedTrack | null>;

  queueLength(guildId: string): Promise<number>;

  /** Node health for /health and dashboard developer page. */
  nodeHealth(): Promise<Array<{ id: string; connected: boolean; players: number; pingMs: number | null; penalty?: number | null }>>;
}
