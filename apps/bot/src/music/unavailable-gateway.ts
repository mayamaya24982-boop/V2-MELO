import type { FilterConfig, NormalizedTrack, RepeatModeValue } from '@melo/shared';
import type { AudioGateway, JoinOptions, PlayOptions, ResolvedTrack, SearchOutcome, AddTracksOptions } from './gateway.js';

/**
 * Audio gateway that is not backed by any node.
 *
 * Used when the Lavalink configuration is unusable (see
 * `config/lavalink.ts`). The previous behaviour was to let `lavalink-client`
 * throw a `SyntaxError` out of `main()`, which `process.exit(1)` turned into a
 * dead bot: music was broken, and so were commands, moderation and settings.
 *
 * Degrading here keeps everything that does not need audio alive, and answers
 * music commands with the `NO_AUDIO_NODE` / `NOT_CONNECTED` errors that
 * `/play` already renders as a clear, actionable message.
 */
export class UnavailableGateway implements AudioGateway {
  constructor(private readonly reason: string) {}

  private fail(): never {
    throw new Error('NO_AUDIO_NODE');
  }

  private failPlayer(): never {
    throw new Error('NOT_CONNECTED');
  }

  async search(_query: string, _requester: { id: string; username: string }): Promise<SearchOutcome> {
    return this.fail();
  }

  async join(_options: JoinOptions): Promise<void> {
    return this.fail();
  }

  async leave(_guildId: string): Promise<void> {
    // Nothing to leave from.
  }

  async playNow(_guildId: string, _track: ResolvedTrack, _options?: PlayOptions): Promise<void> {
    return this.failPlayer();
  }

  async addTracks(_guildId: string, _tracks: ResolvedTrack[], _options?: AddTracksOptions): Promise<void> {
    return this.failPlayer();
  }

  async pause(_guildId: string): Promise<boolean> {
    return false;
  }

  async resume(_guildId: string): Promise<boolean> {
    return false;
  }

  async seek(_guildId: string, _positionMs: number): Promise<void> {
    return this.failPlayer();
  }

  async stop(_guildId: string, _options?: { clearQueue?: boolean }): Promise<void> {
    return this.failPlayer();
  }

  async skip(_guildId: string, _toIndex?: number): Promise<boolean> {
    return false;
  }

  async setVolume(_guildId: string, _volume: number): Promise<void> {
    return this.failPlayer();
  }

  async setRepeat(_guildId: string, _mode: RepeatModeValue): Promise<void> {
    return this.failPlayer();
  }

  getRepeat(_guildId: string): RepeatModeValue {
    return 'off';
  }

  async shuffle(_guildId: string): Promise<number> {
    return this.failPlayer();
  }

  async removeTrack(_guildId: string, _index: number): Promise<NormalizedTrack | null> {
    return null;
  }

  async moveTrack(_guildId: string, _from: number, _to: number): Promise<boolean> {
    return false;
  }

  async clearQueue(_guildId: string): Promise<number> {
    return 0;
  }

  async setFilters(_guildId: string, _config: FilterConfig): Promise<void> {
    return this.failPlayer();
  }

  async getPosition(_guildId: string): Promise<number> {
    return 0;
  }

  async isPlaying(_guildId: string): Promise<boolean> {
    return false;
  }

  async isPaused(_guildId: string): Promise<boolean> {
    return false;
  }

  async currentTrack(_guildId: string): Promise<NormalizedTrack | null> {
    return null;
  }

  async queueLength(_guildId: string): Promise<number> {
    return 0;
  }

  async nodeHealth(): Promise<Array<{ id: string; connected: boolean; players: number; pingMs: number | null; penalty?: number | null }>> {
    return [];
  }

  /** Surfaced by /health so the reason is visible without reading logs. */
  get unavailableReason(): string {
    return this.reason;
  }
}
