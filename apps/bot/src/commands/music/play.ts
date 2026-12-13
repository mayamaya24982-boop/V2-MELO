import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { EmbedBuilder } from 'discord.js';
import { UPLOAD_FORMATS, formatDurationShort, truncate, type TrackInfo } from '@melo/shared';
import type { Command, CommandContext } from '../types.js';
import { memberOf, requesterOf } from '../types.js';
import { EphemeralFlags, deferEphemeral, respond } from '../../utils/discord.js';
import { premiumPlayer } from '../../player/premium-panels.js';
import { v2Payload } from '../../player/design.js';
import { premiumPlayResult } from '../../player/premium-commands.js';

/**
 * /play — resolve a query, URL or attachment and start a real session.
 * Shows the search/playback interface with queue position and request details.
 */
export const playCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('play')
    .setDescription('Play a song, playlist, URL or uploaded audio file')
    .addStringOption((option) =>
      option.setName('query').setDescription('Song name, URL, or search text').setRequired(false).setAutocomplete(true)
    )
    .addAttachmentOption((option) => option.setName('file').setDescription('Upload an audio file (mp3, wav, flac, ogg, m4a, aac)').setRequired(false))
    .addBooleanOption((option) => option.setName('next').setDescription('Add to the front of the queue').setRequired(false)),

  async execute(interaction: ChatInputCommandInteraction, ctx: CommandContext): Promise<void> {
    const guild = interaction.guild;
    if (!guild) {
      await respond(interaction, { content: 'Music only works inside a server.', flags: EphemeralFlags });
      return;
    }
    await deferEphemeral(interaction);
    const allowed = await ctx.permissions.assertPlaybackAllowed(interaction);
    if (!allowed.ok) {
      await respond(interaction, { content: allowed.message, flags: EphemeralFlags });
      return;
    }
    const member = memberOf(interaction);
    const voice = ctx.permissions.assertVoice(member);
    if (!voice.ok || !voice.channelId) {
      await respond(interaction, { content: voice.message, flags: EphemeralFlags });
      return;
    }

    const attachment = interaction.options.getAttachment('file');
    let query = interaction.options.getString('query')?.trim() ?? '';
    if (attachment) {
      await handleAttachment(interaction, ctx, attachment.url, attachment.name, attachment.size, voice.channelId);
      return;
    }
    if (!query) {
      await respond(interaction, { content: 'Provide a song name, link, or audio attachment.', flags: EphemeralFlags });
      return;
    }

    const requester = requesterOf(interaction);
    try {
      const result = await ctx.engine.play({
        guildId: guild.id,
        guildName: guild.name,
        guildIconUrl: guild.iconURL({ size: 128 }),
        voiceChannelId: voice.channelId,
        voiceChannelName: member?.voice.channel?.name ?? null,
        textChannelId: interaction.channelId,
        requester,
        query,
        next: interaction.options.getBoolean('next') ?? false
      });
      if (result.duplicateOf !== undefined) {
        await respond(interaction, { content: `**${truncate(query, 80)}** is already ${result.duplicateOf === 0 ? 'playing' : `at position ${result.duplicateOf}`} in the queue.`, flags: EphemeralFlags });
        return;
      }
      if (!result.added.length) {
        await respond(interaction, { content: 'No playable results found for that request.', flags: EphemeralFlags });
        return;
      }
      const snapshot = await ctx.engine.snapshot(guild.id);
      if (!snapshot) return;
      if (result.playlistName) {
        await respond(
          interaction,
          v2Payload([premiumPlayResult(snapshot, result.added, ctx.emoji, { label: 'Playlist', value: truncate(result.playlistName ?? 'resolved playlist', 80) })])
        );
      } else {
        await respond(interaction, v2Payload([premiumPlayResult(snapshot, result.added, ctx.emoji)]));
      }
    } catch (error) {
      await respond(interaction, { content: describePlayError(error as Error), flags: EphemeralFlags });
    }
  }
};

export async function handleAttachment(
  interaction: ChatInputCommandInteraction,
  ctx: CommandContext,
  url: string,
  name: string,
  size: number | null,
  voiceChannelId: string
): Promise<void> {
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  if (!(UPLOAD_FORMATS as readonly string[]).includes(extension)) {
    await respond(interaction, {
      content: `Unsupported format **.${extension || 'unknown'}**. Supported: ${UPLOAD_FORMATS.map((f) => `.${f}`).join(', ')}.`,
      flags: EphemeralFlags
    });
    return;
  }
  if (size && size > ctx.config.maxUploadBytes) {
    await respond(interaction, {
      content: `That file is ${(size / 1024 / 1024).toFixed(1)} MB — the limit is ${(ctx.config.maxUploadBytes / 1024 / 1024).toFixed(0)} MB.`,
      flags: EphemeralFlags
    });
    return;
  }
  const guild = interaction.guild!;
  const requester = requesterOf(interaction);
  try {
    const result = await ctx.engine.play({
      guildId: guild.id,
      guildName: guild.name,
      guildIconUrl: guild.iconURL({ size: 128 }),
      voiceChannelId,
      voiceChannelName: memberOf(interaction)?.voice.channel?.name ?? null,
      textChannelId: interaction.channelId,
      requester,
      query: url
    });
    const snapshot = await ctx.engine.snapshot(guild.id);
    if (!snapshot) return;
    const first = result.added[0];
    const info: TrackInfo | null = first?.info ?? null;
    await respond(
      interaction,
      v2Payload([
        premiumPlayResult(snapshot, result.added, ctx.emoji, {
          label: 'Attachment',
          value: `\`${truncate(name, 50)}\` · ${info ? formatDurationShort(info.durationMs) : 'unknown length'}`
        })
      ])
    );
  } catch (error) {
    await respond(interaction, { content: describePlayError(error as Error), flags: EphemeralFlags });
  }
}

function describePlayError(error: Error): string {
  switch (error.message) {
    case 'NO_MATCHES':
      return 'No results found. Try a different spelling or paste a direct URL.';
    case 'QUEUE_FULL':
      return 'The queue is full — remove a few tracks or raise the limit in `/settings`.';
    case 'NO_AUDIO_NODE':
      return 'No audio node is connected right now. Check Lavalink (v4.2+ required for DAVE voice).';
    default:
      if (error.message.startsWith('SEARCH_FAILED')) {
        return `The audio source could not resolve that request. ${error.message.includes('yt') ? 'The YouTube source may be rate-limited — try again shortly.' : ''}`.trim();
      }
      return 'Something went wrong while starting playback. Please try again.';
  }
}
