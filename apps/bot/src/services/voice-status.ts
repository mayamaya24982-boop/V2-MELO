import type { Client } from 'discord.js';
import type { PlayerSnapshot } from '@melo/shared';
import { truncate } from '@melo/shared';
import type { Logger } from '../utils/logger.js';

/**
 * Voice channel status controller.
 *
 * Discord exposes `PATCH /channels/:id` with a `status` field for *voice*
 * channels (the text shown under the channel name). Only the channel's status
 * can be changed — never a listener's personal activity. When the bot lacks
 * the permission Discord returns 403 and we simply stop trying until the next
 * permission-changing event.
 *
 * Rate limits: Discord allows a handful of status edits per channel per
 * ~10 minutes, so updates are throttled to one per 12 s and deduplicated.
 */

export interface VoiceStatusState {
  channelId: string;
  text: string;
  updatedAt: number;
  error: string | null;
}

export class VoiceStatusService {
  private readonly lastText = new Map<string, VoiceStatusState>();

  private readonly blocked = new Set<string>();

  private readonly inflight = new Set<string>();

  constructor(
    private readonly client: Client,
    private readonly log: Logger
  ) {}

  /** Allow retrying after a permission fix (called when channels change). */
  clearBlocks(): void {
    this.blocked.clear();
  }

  stateFor(channelId: string): VoiceStatusState | null {
    return this.lastText.get(channelId) ?? null;
  }

  all(): VoiceStatusState[] {
    return [...this.lastText.values()];
  }

  isBlocked(channelId: string): boolean {
    return this.blocked.has(channelId);
  }

  private async patch(channelId: string, status: string): Promise<{ ok: boolean; error: string | null }> {
    const channel = this.client.channels.cache.get(channelId);
    if (!channel) return { ok: false, error: 'channel not cached' };
    if (!('setStatus' in channel)) return { ok: false, error: 'channel type does not support status' };
    try {
      await (channel as unknown as { setStatus: (value: string) => Promise<unknown> }).setStatus(status);
      return { ok: true, error: null };
    } catch (error) {
      const message = (error as Error).message;
      if (/Missing Permissions|50013/i.test(message)) this.blocked.add(channelId);
      return { ok: false, error: message };
    }
  }

  /**
   * Apply the status for a snapshot (called on track changes).
   * Returns the resulting state, or null when the channel is unknown.
   */
  async apply(snapshot: Pick<PlayerSnapshot, 'voiceChannelId' | 'current' | 'paused'>, force = false): Promise<VoiceStatusState | null> {
    const channelId = snapshot.voiceChannelId;
    if (!channelId) return null;
    if (this.blocked.has(channelId) && !force) return this.stateFor(channelId);
    if (this.inflight.has(channelId)) return this.stateFor(channelId);

    const text = snapshot.current
      ? truncate(`${snapshot.paused ? '⏸' : '🎵'} ${snapshot.current.info.title} — ${snapshot.current.info.author}`, 100)
      : '';
    const previous = this.lastText.get(channelId);
    if (!force && previous && previous.text === text && Date.now() - previous.updatedAt < 30_000) return previous;
    if (!force && previous && Date.now() - previous.updatedAt < 12_000) return previous;

    this.inflight.add(channelId);
    try {
      const result = await this.patch(channelId, text);
      const state: VoiceStatusState = {
        channelId,
        text,
        updatedAt: Date.now(),
        error: result.error
      };
      this.lastText.set(channelId, state);
      if (!result.ok) this.log.warn({ channelId, err: result.error }, 'voice status update failed');
      return state;
    } finally {
      this.inflight.delete(channelId);
    }
  }

  /** Explicitly clear the status (e.g. when the player leaves). */
  async clear(channelId: string): Promise<VoiceStatusState | null> {
    if (this.blocked.has(channelId)) return this.stateFor(channelId);
    const result = await this.patch(channelId, '');
    const state: VoiceStatusState = { channelId, text: '', updatedAt: Date.now(), error: result.error };
    this.lastText.set(channelId, state);
    return state;
  }
}
