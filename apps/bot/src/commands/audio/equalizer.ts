import { SlashCommandBuilder } from 'discord.js';
import { PRESET_CHOICES, MOOD_CHOICES } from '../../player/panel-handlers.js';
import type { Command } from '../types.js';
import { EphemeralFlags, deferEphemeral, respond } from '../../utils/discord.js';

/** /equalizer, /studio, /lyrics, /discover, /moods — audio + discovery surfaces. */

export const equalizerCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('equalizer')
    .setDescription('Open the 15-band equalizer or load a preset')
    .addStringOption((o) =>
      o.setName('preset').setDescription('Apply a preset directly').setRequired(false).addChoices(...PRESET_CHOICES.slice(0, 25))
    )
    .addIntegerOption((o) => o.setName('band').setDescription('Band index 1-15 to set a custom gain').setMinValue(1).setMaxValue(15).setRequired(false))
    .addNumberOption((o) => o.setName('gain').setDescription('Gain in dB for the selected band (-12 to 12)').setMinValue(-12).setMaxValue(12).setRequired(false)),

  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const guildId = interaction.guildId!;
    const session = ctx.engine.getSession(guildId);
    if (!session) {
      await respond(interaction, { content: 'Start playback first — the equalizer needs an active player.', flags: EphemeralFlags });
      return;
    }
    const allowed = await ctx.permissions.assertControl(interaction, 'audio');
    if (!allowed.ok) {
      await respond(interaction, { content: allowed.message, flags: EphemeralFlags });
      return;
    }
    const preset = interaction.options.getString('preset');
    const band = interaction.options.getInteger('band');
    const gain = interaction.options.getNumber('gain');
    if (preset) {
      await ctx.engine.applyPreset(guildId, preset);
    } else if (band !== null && gain !== null) {
      const bands = [...session.filters.bands];
      bands[band - 1] = gain;
      await ctx.engine.applyFilters(guildId, { ...session.filters, enabled: true, bands, presetId: 'custom' });
    }
    await ctx.panels.renderEqualizer(interaction);
  }
};

export const studioCommand: Command = {
  data: new SlashCommandBuilder().setName('studio').setDescription('Open the Audio Studio effects rack'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    await ctx.panels.renderStudio(interaction);
  }
};

export const lyricsCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('lyrics')
    .setDescription('Show lyrics for the current track')
    .addSubcommand((s) => s.setName('nowplaying').setDescription('Lyrics for what is playing'))
    .addSubcommand((s) =>
      s
        .setName('search')
        .setDescription('Search lyrics by title / artist')
        .addStringOption((o) => o.setName('query').setDescription('Song title or artist').setRequired(true))
    ),

  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const sub = interaction.options.getSubcommand(true);
    if (sub === 'search') {
      const query = interaction.options.getString('query', true);
      const results = await ctx.lyrics.search(query);
      if (!results.length) {
        await respond(interaction, { content: 'No lyrics found for that search.', flags: EphemeralFlags });
        return;
      }
      const lines = results
        .map((r, i) => `**${i + 1}. ${r.title}** — ${r.artist}${r.synced ? ' · synced' : ''}${r.album ? `\n-# ${r.album}` : ''}`)
        .join('\n\n');
      await respond(interaction, { content: `📝 Lyrics results\n\n${lines}`, flags: EphemeralFlags });
      return;
    }
    await ctx.panels.renderLyrics(interaction);
  }
};

export const discoverCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('discover')
    .setDescription('Personalised recommendations from your listening history')
    .addStringOption((o) => o.setName('mood').setDescription('Blend a mood into the mix').setRequired(false).addChoices(...MOOD_CHOICES))
    .addBooleanOption((o) => o.setName('play').setDescription('Queue the mix immediately').setRequired(false)),

  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const mood = interaction.options.getString('mood') as import('@melo/shared').MoodKey | null;
    const shouldPlay = interaction.options.getBoolean('play') ?? false;
    const result = await ctx.discovery.forUser(interaction.user.id, { mood: mood ?? undefined, limit: 8 });
    if (!result.recommendations.length) {
      await respond(interaction, { content: 'No recommendations available right now — play a few tracks first.', flags: EphemeralFlags });
      return;
    }
    if (shouldPlay) {
      const member = interaction.member && 'roles' in interaction.member ? interaction.member : null;
      const channelId = member && 'voice' in member ? member.voice.channelId : null;
      if (!channelId) {
        await respond(interaction, { content: 'Join a voice channel first.', flags: EphemeralFlags });
        return;
      }
      const queued = await ctx.engine.playResolved({
        guildId: interaction.guildId!,
        guildName: interaction.guild!.name,
        voiceChannelId: channelId,
        textChannelId: interaction.channelId,
        requester: { id: interaction.user.id, username: interaction.user.username },
        tracks: result.recommendations.map((r) => ({
          encoded: r.track.encoded,
          info: r.track.info,
          requester: { id: interaction.user.id, username: interaction.user.username },
          key: `${r.track.info.sourceName}:${r.track.info.identifier}`
        }))
      });
      await respond(interaction, { content: `✨ Queued **${queued.queued}** recommendations${mood ? ` (${mood})` : ''}. ${result.basis}`, flags: EphemeralFlags });
      return;
    }
    const { premiumDiscovery } = await import('../../player/premium-panels.js');
    const { discoveryControlRow } = await import('../../player/premium-commands.js');
    const { v2Payload } = await import('../../player/design.js');
    await respond(interaction, {
      ...v2Payload([
        ...premiumDiscovery(result.recommendations.map((r) => ({ title: r.title, author: r.author, reason: r.reason })), result.basis, ctx.emoji, mood ?? undefined),
        discoveryControlRow(ctx.emoji)
      ]),
      flags: EphemeralFlags
    });
  }
};

export const moodsCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('moods')
    .setDescription('Browse mood mixes (chill, gaming, party, focus…)')
    .addStringOption((o) => o.setName('mood').setDescription('Start a mood mix right away').setRequired(false).addChoices(...MOOD_CHOICES)),

  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const mood = interaction.options.getString('mood') as import('@melo/shared').MoodKey | null;
    const { MOODS } = await import('@melo/shared');
    if (mood) {
      const mix = await ctx.discovery.moodMix(mood, interaction.user.id);
      if (!mix.tracks.length) {
        await respond(interaction, { content: 'Could not build that mood mix — audio nodes may be unavailable.', flags: EphemeralFlags });
        return;
      }
      const member = interaction.member && 'roles' in interaction.member ? interaction.member : null;
      const channelId = member && 'voice' in member ? member.voice.channelId : null;
      if (!channelId) {
        await respond(interaction, { content: 'Join a voice channel first.', flags: EphemeralFlags });
        return;
      }
      const queued = await ctx.engine.playResolved({
        guildId: interaction.guildId!,
        guildName: interaction.guild!.name,
        voiceChannelId: channelId,
        textChannelId: interaction.channelId,
        requester: { id: interaction.user.id, username: interaction.user.username },
        tracks: mix.tracks.map((t) => ({
          encoded: t.encoded,
          info: t.info,
          requester: { id: interaction.user.id, username: interaction.user.username },
          key: `${t.info.sourceName}:${t.info.identifier}`
        }))
      });
      await respond(interaction, { content: `${MOODS[mood].emoji} Queued **${queued.queued}** ${MOODS[mood].label} tracks. ${mix.basis}`, flags: EphemeralFlags });
      return;
    }
    const { moodControlRows, premiumMoodGrid } = await import('../../player/premium-commands.js');
    const { v2Payload } = await import('../../player/design.js');
    await respond(interaction, {
      ...v2Payload([
        premiumMoodGrid(ctx.emoji, Object.values(MOODS).map((m) => ({ key: m.key, label: m.label, emoji: m.emoji, blurb: m.blurb }))),
        ...moodControlRows()
      ]),
      flags: EphemeralFlags
    });
  }
};
