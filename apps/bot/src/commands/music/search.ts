import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { Command, CommandContext } from '../types.js';
import { requesterOf } from '../types.js';
import { EphemeralFlags, deferEphemeral, respond } from '../../utils/discord.js';
import { v2Payload } from '../../player/design.js';
import { premiumLibrary, premiumSearchResults, searchSelectRow } from '../../player/premium-commands.js';

/**
 * /search — browse before you play.
 *
 * Resolves the query through the real Lavalink search (no mock data), renders
 * the results as music cards and queues the chosen track through the normal
 * /play path when a voice session is available.
 */
export const searchCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('search')
    .setDescription('Search for tracks and pick what to play')
    .addStringOption((option) => option.setName('query').setDescription('Song, artist, album or a link').setRequired(true).setAutocomplete(true)),

  async execute(interaction: ChatInputCommandInteraction, ctx: CommandContext): Promise<void> {
    const guild = interaction.guild;
    if (!guild) {
      await respond(interaction, { content: 'Search works inside a server only.', flags: EphemeralFlags });
      return;
    }
    await deferEphemeral(interaction);
    const query = interaction.options.getString('query', true).trim();
    if (!query) {
      await respond(interaction, { content: 'Give me something to search for.', flags: EphemeralFlags });
      return;
    }

    const requester = requesterOf(interaction);
    const resolved = await ctx.engine.resolve(query, requester).catch(() => ({ tracks: [] as never[] }));
    const results = resolved.tracks.slice(0, 8).map((track) => ({
      title: track.info.title,
      author: track.info.author,
      durationMs: track.info.durationMs,
      artworkUrl: track.info.artworkUrl ?? null,
      uri: track.info.uri ?? null,
      source: track.info.sourceName ?? null
    }));

    const containers = results.length
      ? [premiumSearchResults(query, results, ctx.emoji)]
      : [premiumLibrary(ctx.emoji), premiumSearchResults(query, [], ctx.emoji)];
    const select = searchSelectRow(results, query);
    await respond(interaction, { ...v2Payload([...containers, ...(select ? [select] : [])]), flags: EphemeralFlags });
  }
};
