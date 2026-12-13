import type { Client, TextChannel } from 'discord.js';
import type { Player } from 'lavalink-client';
import type { GuildSession } from '../music/engine.js';
import type { CommandContext } from '../commands/types.js';
import { truncate } from '@melo/shared';

/**
 * Presence + voice channel status.
 *
 * A hosted bot can only change ITS OWN presence (the bot account), never a
 * listener's personal Rich Presence. Rich Presence for humans would require a
 * separate opt-in desktop client using the official Discord Social SDK — that
 * is documented as an experimental companion, not faked here.
 *
 * Voice channel *status* (the little text under a channel name) is set via the
 * officially supported `Channel#setStatus` endpoint and degrades gracefully
 * when the bot lacks "Set Voice Channel Status".
 */

export function buildNowPlayingActivity(session: GuildSession): { name: string; type: number } | null {
  if (!session.currentTrack) return null;
  const title = truncate(session.currentTrack.info.title, 100);
  const artist = truncate(session.currentTrack.info.author, 40);
  return { name: `${title} · ${artist}`, type: 2 };
}

/** Update the voice channel status text (best effort, rate-limit aware). */
const lastStatusUpdate = new Map<string, number>();

export async function maybeUpdateVoiceStatus(player: Player, ctx: CommandContext, client?: Client): Promise<void> {
  const session = ctx.engine.getSession(player.guildId);
  if (!session?.voiceChannelId || !session.currentTrack) return;
  const now = Date.now();
  const last = lastStatusUpdate.get(session.voiceChannelId) ?? 0;
  if (now - last < 12_000) return;
  lastStatusUpdate.set(session.voiceChannelId, now);
  try {
    const guild = client?.guilds.cache.get(player.guildId);
    if (!guild) return;
    const voiceChannel = guild.channels.cache.get(session.voiceChannelId);
    if (!voiceChannel || !('setStatus' in voiceChannel)) return;
    const label = truncate(`🎵 ${session.currentTrack.info.title} — ${session.currentTrack.info.author}`, 100);
    await (voiceChannel as unknown as { setStatus: (status: string) => Promise<unknown> }).setStatus(label);
  } catch {
    // missing permission or unsupported — silently ignore
  }
}

/** Clear the voice status when playback ends. */
export async function clearVoiceStatus(guildId: string, channelId: string, client: Client): Promise<void> {
  try {
    const guild = client.guilds.cache.get(guildId);
    const channel = guild?.channels.cache.get(channelId);
    if (channel && 'setStatus' in channel) {
      await (channel as unknown as { setStatus: (status: string) => Promise<unknown> }).setStatus('');
    }
  } catch {
    // ignore
  }
}

export function sendableChannel(client: Client, channelId: string | null): TextChannel | null {
  if (!channelId) return null;
  const channel = client.channels.cache.get(channelId);
  return channel && channel.isSendable() ? (channel as TextChannel) : null;
}
