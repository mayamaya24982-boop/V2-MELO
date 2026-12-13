import type { Client, Message, TextChannel } from 'discord.js';
import type { EmojiManager, PlayerSnapshot } from '@melo/shared';
import type { Logger } from '../utils/logger.js';
import type { MeloDatabase } from '@melo/db';
import type { MusicEngine } from '../music/engine.js';
import { premiumPlayer } from './premium-panels.js';
import { v2Payload } from './design.js';

/**
 * Live now-playing controller.
 *
 * The player card is a single message that gets *edited in place*. Every edit
 * is driven by a real snapshot change (track start, pause, volume, effect,
 * seek), so what the card shows — including the progress rail — is genuine
 * engine state, never a decorative animation.
 *
 * Design notes:
 *  - Edits are throttled per guild (Discord rate limits message edits hard).
 *  - A queued re-render coalesces bursts (e.g. skip + volume in one tick).
 *  - The message id survives restarts via the `controller_messages` table.
 */

const MIN_EDIT_INTERVAL_MS = 4_000;

interface PanelState {
  channelId: string;
  messageId: string;
  lastEdit: number;
  pending?: NodeJS.Timeout;
  lastSignature?: string;
}

export class NowPlayingController {
  private readonly panels = new Map<string, PanelState>();

  constructor(
    private readonly deps: {
      client: Client;
      engine: MusicEngine;
      db: MeloDatabase;
      emojiFor: (guildId: string | null) => EmojiManager;
      log: Logger;
    }
  ) {}

  /** Adopt previously stored panels so a restart edits the same message. */
  async restore(): Promise<void> {
    // Panels are restored lazily on the first update; nothing to eagerly load.
  }

  /**
   * Publish (or refresh) the panel for a guild.
   * Returns the message so callers can reply with a pointer if needed.
   */
  async publish(guildId: string, channelId: string): Promise<Message | null> {
    const snapshot = await this.deps.engine.snapshot(guildId);
    if (!snapshot) return null;
    const payload = v2Payload(premiumPlayer(snapshot, this.deps.emojiFor(guildId)));
    const channel = await this.resolveChannel(guildId, channelId);
    if (!channel) return null;

    const stored = await this.deps.db.controllers.get(guildId, 'player').catch(() => null);
    if (stored) {
      const existing = await this.fetchMessage(channel, stored.messageId);
      if (existing) {
        const edited = await existing.edit(payload as never).catch(() => null);
        if (edited) {
          this.panels.set(guildId, { channelId: channel.id, messageId: edited.id, lastEdit: Date.now(), lastSignature: signature(snapshot) });
          return edited;
        }
      }
    }

    const sent = await channel.send(payload as never).catch(() => null);
    if (!sent) return null;
    await this.deps.db.controllers.save(guildId, 'player', channel.id, sent.id).catch(() => undefined);
    this.panels.set(guildId, { channelId: channel.id, messageId: sent.id, lastEdit: Date.now(), lastSignature: signature(snapshot) });
    return sent;
  }

  /**
   * Re-render after a real state change.
   * Throttled and coalesced: a burst of engine events yields at most one edit.
   */
  async refresh(guildId: string, options: { force?: boolean; snapshot?: PlayerSnapshot } = {}): Promise<void> {
    const state = this.panels.get(guildId);
    const stored = state ?? (await this.recover(guildId));
    if (!stored) return;

    const snapshot = options.snapshot ?? (await this.deps.engine.snapshot(guildId));
    if (!snapshot) return;

    // Nothing that the card renders actually changed → no API call at all.
    const next = signature(snapshot);
    if (!options.force && stored.lastSignature === next) return;

    const elapsed = Date.now() - stored.lastEdit;
    if (!options.force && elapsed < MIN_EDIT_INTERVAL_MS) {
      if (stored.pending) return;
      stored.pending = setTimeout(() => {
        stored.pending = undefined;
        void this.refresh(guildId, { force: true });
      }, MIN_EDIT_INTERVAL_MS - elapsed);
      stored.pending.unref?.();
      return;
    }

    if (stored.pending) {
      clearTimeout(stored.pending);
      stored.pending = undefined;
    }

    const channel = await this.resolveChannel(guildId, stored.channelId);
    if (!channel) return;
    const message = await this.fetchMessage(channel, stored.messageId);
    if (!message) {
      // The message was deleted — forget it so the next publish creates a new one.
      this.panels.delete(guildId);
      await this.deps.db.controllers.remove(guildId, 'player').catch(() => undefined);
      return;
    }
    const payload = v2Payload(premiumPlayer(snapshot, this.deps.emojiFor(guildId)));
    const edited = await message.edit(payload as never).catch(() => null);
    if (!edited) {
      this.deps.log.debug({ guildId }, 'now-playing panel edit failed');
      return;
    }
    stored.lastEdit = Date.now();
    stored.lastSignature = next;
  }

  /** Stop tracking a guild (session ended). The message itself is left alone. */
  async detach(guildId: string): Promise<void> {
    const state = this.panels.get(guildId);
    if (state?.pending) clearTimeout(state.pending);
    this.panels.delete(guildId);
    await this.deps.db.controllers.remove(guildId, 'player').catch(() => undefined);
  }

  // ── Internals ──────────────────────────────────────────────────────

  private async recover(guildId: string): Promise<PanelState | null> {
    const stored = await this.deps.db.controllers.get(guildId, 'player').catch(() => null);
    if (!stored) return null;
    const state: PanelState = { channelId: stored.channelId, messageId: stored.messageId, lastEdit: 0 };
    this.panels.set(guildId, state);
    return state;
  }

  private async resolveChannel(guildId: string, channelId: string): Promise<TextChannel | null> {
    const guild = this.deps.client.guilds.cache.get(guildId);
    if (!guild) return null;
    const cached = guild.channels.cache.get(channelId);
    if (cached?.isTextBased() && 'send' in cached) return cached as TextChannel;
    const fetched = await guild.channels.fetch(channelId).catch(() => null);
    return fetched?.isTextBased() && 'send' in fetched ? (fetched as TextChannel) : null;
  }

  private async fetchMessage(channel: TextChannel, messageId: string): Promise<Message | null> {
    return channel.messages.fetch(messageId).catch(() => null);
  }
}

/**
 * A compact signature of everything the player card renders.
 * Used to skip edits that would not change a single character.
 */
function signature(snapshot: PlayerSnapshot): string {
  return [
    snapshot.current?.key ?? 'none',
    snapshot.paused ? 'paused' : 'playing',
    Math.floor(snapshot.positionMs / 5_000),
    snapshot.queue.length,
    snapshot.volume,
    snapshot.repeat,
    snapshot.autoplay ? 'ap' : 'no-ap',
    snapshot.filters.presetId ?? 'custom',
    snapshot.filters.enabled ? 'eq-on' : 'eq-off',
    snapshot.filters.effects.bassBoost > 0 ? 'bass' : 'no-bass',
    snapshot.listenerCount
  ].join('|');
}
