import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { Command, CommandContext } from '../types.js';
import { memberOf } from '../types.js';
import { EphemeralFlags, deferEphemeral, respond } from '../../utils/discord.js';
import { premiumPlayer } from '../../player/premium-panels.js';
import { v2Payload } from '../../player/design.js';
import { formatDuration } from '@melo/shared';

/** Playback control commands. Each maps to a real engine operation. */

async function guard(interaction: ChatInputCommandInteraction, ctx: CommandContext): Promise<boolean> {
  const session = interaction.guildId ? ctx.engine.getSession(interaction.guildId) : undefined;
  if (!session) {
    await respond(interaction, { content: 'MELO is not in a voice channel. Use **/play** to start a session.', flags: EphemeralFlags });
    return false;
  }
  const allowed = await ctx.permissions.assertControl(interaction, 'player', { djModeActive: session.djMode });
  if (!allowed.ok) {
    await respond(interaction, { content: allowed.message, flags: EphemeralFlags });
    return false;
  }
  return true;
}

export const nowPlayingCommand: Command = {
  data: new SlashCommandBuilder().setName('nowplaying').setDescription('Show the full player with live controls'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const snapshot = interaction.guildId ? await ctx.engine.snapshot(interaction.guildId) : null;
    if (!snapshot) {
      await respond(interaction, { content: 'Nothing is playing. Use **/play** to start.', flags: EphemeralFlags });
      return;
    }
    await respond(interaction, v2Payload(premiumPlayer(snapshot, ctx.emoji)));
  }
};

export const pauseCommand: Command = {
  data: new SlashCommandBuilder().setName('pause').setDescription('Pause playback'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (!(await guard(interaction, ctx))) return;
    const paused = await ctx.engine.pause(interaction.guildId!);
    await respond(interaction, { content: paused ? '⏸️ Paused.' : 'Playback is already paused.', flags: EphemeralFlags });
  }
};

export const resumeCommand: Command = {
  data: new SlashCommandBuilder().setName('resume').setDescription('Resume playback'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (!(await guard(interaction, ctx))) return;
    const resumed = await ctx.engine.resume(interaction.guildId!);
    await respond(interaction, { content: resumed ? '▶️ Resumed.' : 'Playback is not paused.', flags: EphemeralFlags });
  }
};

export const skipCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('skip')
    .setDescription('Skip the current track')
    .addIntegerOption((o) => o.setName('to').setDescription('Jump to queue position (1-based)').setMinValue(1).setRequired(false)),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (!(await guard(interaction, ctx))) return;
    const to = interaction.options.getInteger('to');
    const guildId = interaction.guildId!;
    if (to) {
      const ok = await ctx.engine.jumpTo(guildId, to - 1);
      await respond(interaction, { content: ok ? `⏭️ Jumped to queue position **${to}**.` : 'That position is not in the queue.', flags: EphemeralFlags });
      return;
    }
    const snapshot = await ctx.engine.snapshot(guildId);
    if (!snapshot || !snapshot.current) {
      await respond(interaction, { content: 'Nothing is playing right now.', flags: EphemeralFlags });
      return;
    }
    await ctx.engine.skip(guildId);
    const next = await ctx.engine.snapshot(guildId);
    await respond(interaction, {
      content: next?.current ? `⏭️ Skipped — now playing **${next.current.info.title}**.` : '⏭️ Skipped. The queue is now empty.',
      flags: EphemeralFlags
    });
  }
};

export const previousCommand: Command = {
  data: new SlashCommandBuilder().setName('previous').setDescription('Play the previous track'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (!(await guard(interaction, ctx))) return;
    const track = await ctx.engine.previous(interaction.guildId!);
    await respond(interaction, {
      content: track ? `⏮️ Replaying **${track.info.title}** — ${track.info.author}.` : 'There is no earlier track in this session.',
      flags: EphemeralFlags
    });
  }
};

export const stopCommand: Command = {
  data: new SlashCommandBuilder().setName('stop').setDescription('Stop playback and clear the queue'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (!(await guard(interaction, ctx))) return;
    await ctx.engine.stop(interaction.guildId!);
    await ctx.engine.clearQueue(interaction.guildId!).catch(() => undefined);
    await respond(interaction, { content: '⏹️ Stopped and cleared the queue.', flags: EphemeralFlags });
  }
};

export const volumeCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('volume')
    .setDescription('Set the player volume (0-200%)')
    .addIntegerOption((o) => o.setName('percent').setDescription('Volume percentage').setMinValue(0).setMaxValue(200).setRequired(true)),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (!(await guard(interaction, ctx))) return;
    const volume = await ctx.engine.setVolume(interaction.guildId!, interaction.options.getInteger('percent', true));
    await respond(interaction, { content: `🔊 Volume set to **${volume}%**.`, flags: EphemeralFlags });
  }
};

export const seekCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('seek')
    .setDescription('Seek to a position in the current track')
    .addStringOption((o) => o.setName('position').setDescription('mm:ss or seconds, e.g. 1:45 or 105').setRequired(true)),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (!(await guard(interaction, ctx))) return;
    const raw = interaction.options.getString('position', true);
    const ms = parsePosition(raw);
    if (ms === null) {
      await respond(interaction, { content: 'Use `mm:ss` or seconds, e.g. `1:45` or `105`.', flags: EphemeralFlags });
      return;
    }
    const target = await ctx.engine.seek(interaction.guildId!, ms);
    await respond(interaction, { content: `⏩ Seeked to **${formatDuration(target)}**.`, flags: EphemeralFlags });
  }
};

export const loopCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('loop')
    .setDescription('Set the loop mode')
    .addStringOption((o) =>
      o
        .setName('mode')
        .setDescription('Loop mode')
        .setRequired(true)
        .addChoices({ name: 'Off', value: 'off' }, { name: 'Track', value: 'track' }, { name: 'Queue', value: 'queue' })
    ),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (!(await guard(interaction, ctx))) return;
    const mode = interaction.options.getString('mode', true) as 'off' | 'track' | 'queue';
    await ctx.engine.setRepeat(interaction.guildId!, mode);
    await respond(interaction, { content: `🔁 Loop set to **${mode}**.`, flags: EphemeralFlags });
  }
};

export const shuffleCommand: Command = {
  data: new SlashCommandBuilder().setName('shuffle').setDescription('Shuffle the upcoming queue'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (!(await guard(interaction, ctx))) return;
    const count = await ctx.engine.shuffle(interaction.guildId!);
    await respond(interaction, { content: `🔀 Shuffled **${count}** upcoming tracks.`, flags: EphemeralFlags });
  }
};

export const autoplayCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('autoplay')
    .setDescription('Toggle autoplay (MELO keeps the music going with related tracks)')
    .addBooleanOption((o) => o.setName('enabled').setDescription('Force on/off instead of toggling').setRequired(false)),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (!(await guard(interaction, ctx))) return;
    const enabled = await ctx.engine.toggleAutoplay(interaction.guildId!, interaction.options.getBoolean('enabled') ?? undefined);
    await respond(interaction, {
      content: enabled
        ? '✨ Autoplay is **on** — when the queue ends I continue with related tracks (each one shows its reason in the dashboard).'
        : 'Autoplay is **off** — playback stops when the queue ends.',
      flags: EphemeralFlags
    });
  }
};

export const joinCommand: Command = {
  data: new SlashCommandBuilder().setName('join').setDescription('Join your voice channel'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const member = memberOf(interaction);
    const voice = ctx.permissions.assertVoice(member);
    if (!voice.ok || !voice.channelId) {
      await respond(interaction, { content: voice.message, flags: EphemeralFlags });
      return;
    }
    const guild = interaction.guild!;
    await ctx.engine.join({
      guildId: guild.id,
      guildName: guild.name,
      guildIconUrl: guild.iconURL({ size: 128 }),
      voiceChannelId: voice.channelId,
      voiceChannelName: member?.voice.channel?.name ?? null,
      textChannelId: interaction.channelId
    });
    await respond(interaction, { content: `🔊 Joined **${member?.voice.channel?.name ?? 'your channel'}**. Use **/play** to start.`, flags: EphemeralFlags });
  }
};

export const leaveCommand: Command = {
  data: new SlashCommandBuilder().setName('leave').setDescription('Disconnect MELO from the voice channel'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const session = interaction.guildId ? ctx.engine.getSession(interaction.guildId) : undefined;
    if (!session) {
      await respond(interaction, { content: 'I am not connected to a voice channel.', flags: EphemeralFlags });
      return;
    }
    const allowed = await ctx.permissions.assertControl(interaction, 'player', { djModeActive: session.djMode });
    if (!allowed.ok) {
      await respond(interaction, { content: allowed.message, flags: EphemeralFlags });
      return;
    }
    await ctx.engine.destroySession(interaction.guildId!);
    await respond(interaction, { content: '👋 Left the voice channel and cleared the session.', flags: EphemeralFlags });
  }
};

export const clearCommand: Command = {
  data: new SlashCommandBuilder().setName('clear').setDescription('Clear all upcoming tracks (keeps the current one)'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (!(await guard(interaction, ctx))) return;
    const count = await ctx.engine.clearQueue(interaction.guildId!);
    await respond(interaction, { content: `🗑️ Removed **${count}** tracks from the queue.`, flags: EphemeralFlags });
  }
};

export const queueCommand: Command = {
  data: new SlashCommandBuilder().setName('queue').setDescription('Open the interactive queue'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    await ctx.panels.renderQueue(interaction, 0);
  }
};

export function parsePosition(raw: string): number | null {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const match = /^(\d{1,3}):(\d{1,2})(?::(\d{1,2}))?$/.exec(trimmed);
  if (!match) return null;
  if (match[3]) {
    const [, h, m, s] = match;
    return (Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000;
  }
  const [, m, s] = match;
  return (Number(m) * 60 + Number(s)) * 1000;
}

/** Re-exported for the /queue embed usage on older panels. */
