import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type ChatInputCommandInteraction
} from 'discord.js';
import { FALLBACK_ARTWORK, formatDurationShort, truncate, type PlaylistRecord } from '@melo/shared';
import type { Command, CommandContext } from '../types.js';
import { EphemeralFlags, deferEphemeral, respond } from '../../utils/discord.js';
import { premiumPlaylistDetail, premiumPlaylists } from '../../player/premium-panels.js';
import { premiumPlaylistHealth } from '../../player/premium-commands.js';
import { v2Payload } from '../../player/design.js';

/**
 * /playlist — personal, private-by-default playlist system.
 * Every subcommand enforces ownership through the data layer.
 */
export const playlistCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('playlist')
    .setDescription('Create and manage your personal playlists')
    .addSubcommand((sub) => sub.setName('list').setDescription('Show your playlist library'))
    .addSubcommand((sub) =>
      sub
        .setName('create')
        .setDescription('Create a new playlist')
        .addStringOption((o) => o.setName('name').setDescription('Playlist name').setRequired(true).setMaxLength(100))
        .addStringOption((o) => o.setName('description').setDescription('Optional description').setRequired(false).setMaxLength(300))
        .addBooleanOption((o) => o.setName('public').setDescription('Make it visible to others (default private)').setRequired(false))
    )
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Add the current track or a link to a playlist')
        .addStringOption((o) => o.setName('playlist').setDescription('Playlist name').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('query').setDescription('Song or URL (defaults to the current track)').setRequired(false))
    )
    .addSubcommand((sub) =>
      sub
        .setName('view')
        .setDescription('View a playlist')
        .addStringOption((o) => o.setName('playlist').setDescription('Playlist name').setRequired(true).setAutocomplete(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('play')
        .setDescription('Queue a playlist')
        .addStringOption((o) => o.setName('playlist').setDescription('Playlist name').setRequired(true).setAutocomplete(true))
        .addBooleanOption((o) => o.setName('shuffle').setDescription('Shuffle before queuing').setRequired(false))
    )
    .addSubcommand((sub) =>
      sub
        .setName('shuffle')
        .setDescription('Shuffle a playlist’s track order')
        .addStringOption((o) => o.setName('playlist').setDescription('Playlist name').setRequired(true).setAutocomplete(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a track by its playlist position')
        .addStringOption((o) => o.setName('playlist').setDescription('Playlist name').setRequired(true).setAutocomplete(true))
        .addIntegerOption((o) => o.setName('position').setDescription('Track number in the playlist').setRequired(true).setMinValue(1))
    )
    .addSubcommand((sub) =>
      sub
        .setName('rename')
        .setDescription('Rename a playlist')
        .addStringOption((o) => o.setName('playlist').setDescription('Playlist name').setRequired(true).setAutocomplete(true))
        .addStringOption((o) => o.setName('name').setDescription('New name').setRequired(true).setMaxLength(100))
    )
    .addSubcommand((sub) =>
      sub
        .setName('delete')
        .setDescription('Delete a playlist')
        .addStringOption((o) => o.setName('playlist').setDescription('Playlist name').setRequired(true).setAutocomplete(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('share')
        .setDescription('Make a playlist public or private')
        .addStringOption((o) => o.setName('playlist').setDescription('Playlist name').setRequired(true).setAutocomplete(true))
        .addBooleanOption((o) => o.setName('public').setDescription('Public = visible to others').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('export')
        .setDescription('Export a playlist as a JSON file')
        .addStringOption((o) => o.setName('playlist').setDescription('Playlist name').setRequired(true).setAutocomplete(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName('import')
        .setDescription('Import a playlist from a JSON file or playlist URL')
        .addAttachmentOption((o) => o.setName('file').setDescription('JSON export from MELO').setRequired(false))
        .addStringOption((o) => o.setName('url').setDescription('YouTube / Spotify / SoundCloud playlist URL').setRequired(false))
    )
    .addSubcommand((sub) =>
      sub
        .setName('health')
        .setDescription('Check a playlist for unavailable tracks')
        .addStringOption((o) => o.setName('playlist').setDescription('Playlist name').setRequired(true).setAutocomplete(true))
    ),

  async execute(interaction: ChatInputCommandInteraction, ctx: CommandContext): Promise<void> {
    if (!interaction.guild) {
      await respond(interaction, { content: 'Playlists are managed inside a server.', flags: EphemeralFlags });
      return;
    }
    await deferEphemeral(interaction);
    const sub = interaction.options.getSubcommand(true);
    const userId = interaction.user.id;
    await ctx.db.users.upsert({
      id: userId,
      username: interaction.user.username,
      globalName: interaction.user.globalName,
      avatarHash: interaction.user.avatar
    });

    const resolvePlaylist = async (): Promise<PlaylistRecord | null> => {
      const name = interaction.options.getString('playlist', true);
      const list = await ctx.db.playlists.listForUser(userId, { includePublic: true });
      return (
        list.find((p) => p.name.toLowerCase() === name.toLowerCase()) ??
        list.find((p) => p.name.toLowerCase().includes(name.toLowerCase())) ??
        null
      );
    };

    try {
      switch (sub) {
        case 'list': {
          const list = await ctx.db.playlists.listForUser(userId, { includePublic: true });
          const rows: Array<ActionRowBuilder<ButtonBuilder> | ActionRowBuilder<StringSelectMenuBuilder>> = [];
          if (list.length) {
            rows.push(
              new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                new StringSelectMenuBuilder()
                  .setCustomId('playlist:open')
                  .setPlaceholder('Open a playlist')
                  .addOptions(
                    list.slice(0, 25).map((p) =>
                      new StringSelectMenuOptionBuilder()
                        .setLabel(truncate(p.name, 100))
                        .setDescription(`${p.trackCount} tracks · ${formatDurationShort(p.totalDurationMs)}`)
                        .setValue(p.id)
                    )
                  )
              )
            );
            rows.push(
              new ActionRowBuilder<ButtonBuilder>().addComponents(
                new ButtonBuilder()
                  .setCustomId('pl:play:' + list[0]!.id)
                  .setStyle(ButtonStyle.Success)
                  .setEmoji(ctx.emoji.componentEmoji('play'))
                  .setLabel(`Play ${truncate(list[0]!.name, 24)}`),
                new ButtonBuilder().setCustomId('pl:list:0').setStyle(ButtonStyle.Secondary).setEmoji(ctx.emoji.componentEmoji('playlist')).setLabel('Gallery')
              )
            );
          }
          await respond(interaction, v2Payload([
            ...premiumPlaylists(list, interaction.user.displayName ?? interaction.user.username, ctx.emoji),
            ...rows
          ]));
          return;
        }
        case 'create': {
          const name = interaction.options.getString('name', true);
          const playlist = await ctx.db.playlists.create({
            ownerId: userId,
            guildId: interaction.guild.id,
            name,
            description: interaction.options.getString('description'),
            isPublic: interaction.options.getBoolean('public') ?? false
          });
          await respond(interaction, {
            content: `✅ Created **${playlist.name}** — use \`/playlist add\` while a track is playing, or add from the dashboard.`,
            flags: EphemeralFlags
          });
          return;
        }
        case 'add': {
          const playlist = await resolvePlaylist();
          if (!playlist) {
            await respond(interaction, { content: 'Playlist not found in your library.', flags: EphemeralFlags });
            return;
          }
          const query = interaction.options.getString('query');
          let tracks: Array<{ title: string; author: string; identifier: string; uri: string | null; coverUrl: string | null; durationMs: number; sourceName: string | null }> = [];
          if (query) {
            const result = await ctx.engine.resolve(query, { id: userId, username: interaction.user.username });
            tracks = result.tracks.slice(0, 50).map((t) => ({
              title: t.info.title,
              author: t.info.author,
              identifier: t.info.identifier,
              uri: t.info.uri ?? null,
              coverUrl: t.info.artworkUrl ?? null,
              durationMs: t.info.durationMs,
              sourceName: t.info.sourceName ?? null
            }));
          } else {
            const snapshot = await ctx.engine.snapshot(interaction.guild.id);
            if (!snapshot?.current) {
              await respond(interaction, { content: 'Nothing is playing — pass a song name or link, or start playback first.', flags: EphemeralFlags });
              return;
            }
            tracks = [
              {
                title: snapshot.current.info.title,
                author: snapshot.current.info.author,
                identifier: snapshot.current.info.identifier,
                uri: snapshot.current.info.uri ?? null,
                coverUrl: snapshot.current.info.artworkUrl ?? null,
                durationMs: snapshot.current.info.durationMs,
                sourceName: snapshot.current.info.sourceName ?? null
              }
            ];
          }
          if (!tracks.length) {
            await respond(interaction, { content: 'No tracks found to add.', flags: EphemeralFlags });
            return;
          }
          const result = await ctx.db.playlists.addTracks(playlist.id, userId, tracks);
          await respond(interaction, {
            content: [
              `✅ Added **${result.added}** track${result.added === 1 ? '' : 's'} to **${playlist.name}**.`,
              result.duplicates ? `\n• ${result.duplicates} already in the playlist (skipped)` : '',
              result.overLimit ? `\n• ${result.overLimit} skipped — playlist is full` : ''
            ].join(''),
            flags: EphemeralFlags
          });
          return;
        }
        case 'view': {
          const playlist = await resolvePlaylist();
          if (!playlist) {
            await respond(interaction, { content: 'Playlist not found in your library.', flags: EphemeralFlags });
            return;
          }
          const detail = await ctx.db.playlists.detail(playlist.id, userId);
          const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(`pl:play:${playlist.id}`).setStyle(ButtonStyle.Success).setEmoji(ctx.emoji.componentEmoji('play')).setLabel('Play'),
            new ButtonBuilder().setCustomId(`pl:shuffle:${playlist.id}`).setStyle(ButtonStyle.Secondary).setEmoji(ctx.emoji.componentEmoji('shuffle')).setLabel('Shuffle'),
            new ButtonBuilder().setLabel('Open dashboard').setStyle(ButtonStyle.Link).setURL(`${ctx.config.publicUrl}/playlists/${playlist.id}`)
          );
          await respond(
            interaction,
            v2Payload([
              ...premiumPlaylistDetail(
                {
                  name: detail.name,
                  description: detail.description,
                  tracks: detail.tracks,
                  trackCount: detail.trackCount,
                  totalDurationMs: detail.totalDurationMs,
                  isPublic: detail.isPublic,
                  isCollaborative: detail.isCollaborative,
                  artworkUrl: detail.artworkUrl
                },
                ctx.emoji
              ),
              buttons
            ])
          );
          return;
        }
        case 'play':
        case 'shuffle': {
          const playlist = await resolvePlaylist();
          if (!playlist) {
            await respond(interaction, { content: 'Playlist not found in your library.', flags: EphemeralFlags });
            return;
          }
          const detail = await ctx.db.playlists.detail(playlist.id, userId);
          if (!detail.tracks.length) {
            await respond(interaction, { content: `**${playlist.name}** has no tracks yet.`, flags: EphemeralFlags });
            return;
          }
          const member = interaction.member && 'roles' in interaction.member ? (interaction.member as import('discord.js').GuildMember) : null;
          const channelId = member?.voice.channelId;
          if (!channelId) {
            await respond(interaction, { content: 'Join a voice channel first.', flags: EphemeralFlags });
            return;
          }
          const tracks = detail.tracks.map((t) => ({
            encoded: null,
            info: {
              identifier: t.identifier,
              title: t.title,
              author: t.author,
              durationMs: t.durationMs,
              uri: t.uri,
              artworkUrl: t.coverUrl,
              sourceName: t.sourceName
            },
            requester: { id: userId, username: interaction.user.username },
            key: `${t.sourceName ?? 'unknown'}:${t.identifier}`
          }));
          const result = await ctx.engine.playResolved({
            guildId: interaction.guild.id,
            guildName: interaction.guild.name,
            guildIconUrl: interaction.guild.iconURL({ size: 128 }),
            voiceChannelId: channelId,
            textChannelId: interaction.channelId,
            requester: { id: userId, username: interaction.user.displayName ?? interaction.user.username },
            tracks,
            shuffle: sub === 'shuffle' || (interaction.options.getBoolean('shuffle') ?? false)
          });
          await respond(interaction, {
            content: `🎶 Queued **${result.queued}** tracks from **${playlist.name}**${result.startedNow ? ' — playback started.' : '.'}`,
            flags: EphemeralFlags
          });
          return;
        }
        case 'remove': {
          const playlist = await resolvePlaylist();
          if (!playlist) {
            await respond(interaction, { content: 'Playlist not found in your library.', flags: EphemeralFlags });
            return;
          }
          const position = interaction.options.getInteger('position', true);
          const detail = await ctx.db.playlists.detail(playlist.id, userId);
          const track = detail.tracks[position - 1];
          if (!track) {
            await respond(interaction, { content: `There is no track at position ${position}.`, flags: EphemeralFlags });
            return;
          }
          await ctx.db.playlists.removeTrack(playlist.id, userId, track.id);
          await respond(interaction, { content: `🗑️ Removed **${truncate(track.title, 80)}** from **${playlist.name}**.`, flags: EphemeralFlags });
          return;
        }
        case 'rename': {
          const playlist = await resolvePlaylist();
          if (!playlist) {
            await respond(interaction, { content: 'Playlist not found in your library.', flags: EphemeralFlags });
            return;
          }
          const updated = await ctx.db.playlists.rename(playlist.id, userId, interaction.options.getString('name', true));
          await respond(interaction, { content: `✏️ Renamed to **${updated.name}**.`, flags: EphemeralFlags });
          return;
        }
        case 'delete': {
          const playlist = await resolvePlaylist();
          if (!playlist) {
            await respond(interaction, { content: 'Playlist not found in your library.', flags: EphemeralFlags });
            return;
          }
          const confirmRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(`pl:delete:${playlist.id}`).setStyle(ButtonStyle.Danger).setEmoji(ctx.emoji.componentEmoji('trash')).setLabel('Confirm delete'),
            new ButtonBuilder().setCustomId('pl:cancel').setStyle(ButtonStyle.Secondary).setLabel('Cancel')
          );
          await respond(interaction, {
            content: `Delete **${playlist.name}** with **${playlist.trackCount}** tracks? This cannot be undone.`,
            components: [confirmRow.toJSON()],
            flags: EphemeralFlags
          });
          return;
        }
        case 'share': {
          const playlist = await resolvePlaylist();
          if (!playlist) {
            await respond(interaction, { content: 'Playlist not found in your library.', flags: EphemeralFlags });
            return;
          }
          const isPublic = interaction.options.getBoolean('public', true);
          await ctx.db.playlists.updateMeta(playlist.id, userId, { isPublic });
          await respond(interaction, {
            content: isPublic
              ? `🌐 **${playlist.name}** is now public — others can find it on your profile.`
              : `🔒 **${playlist.name}** is private again.`,
            flags: EphemeralFlags
          });
          return;
        }
        case 'export': {
          const playlist = await resolvePlaylist();
          if (!playlist) {
            await respond(interaction, { content: 'Playlist not found in your library.', flags: EphemeralFlags });
            return;
          }
          const { playlist: detail } = await ctx.db.playlists.exportPlaylist(playlist.id, userId);
          const payload = {
            format: 'melo-playlist',
            version: 1,
            exportedAt: new Date().toISOString(),
            name: detail.name,
            description: detail.description,
            tracks: detail.tracks.map((t) => ({ title: t.title, author: t.author, identifier: t.identifier, uri: t.uri, durationMs: t.durationMs, sourceName: t.sourceName }))
          };
          await respond(interaction, {
            content: `📦 Exported **${detail.tracks.length}** tracks.`,
            files: [{ attachment: Buffer.from(JSON.stringify(payload, null, 2)), name: `${detail.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json` }],
            flags: EphemeralFlags
          });
          return;
        }
        case 'import': {
          const file = interaction.options.getAttachment('file');
          const url = interaction.options.getString('url');
          if (!file && !url) {
            await respond(interaction, { content: 'Attach a MELO JSON export or provide a playlist URL.', flags: EphemeralFlags });
            return;
          }
          if (file) {
            if (file.size && file.size > 2 * 1024 * 1024) {
              await respond(interaction, { content: 'That file is too large (max 2 MB for JSON imports).', flags: EphemeralFlags });
              return;
            }
            const response = await fetch(file.url);
            const json = (await response.json()) as { format?: string; name?: string; description?: string; tracks?: Array<{ title: string; author: string; identifier: string; uri?: string | null; durationMs?: number; sourceName?: string | null }> };
            if (json.format !== 'melo-playlist' || !Array.isArray(json.tracks)) {
              await respond(interaction, { content: 'That JSON is not a MELO playlist export.', flags: EphemeralFlags });
              return;
            }
            const imported = await ctx.db.playlists.importPlaylist(userId, {
              name: json.name ?? 'Imported playlist',
              description: json.description ?? null,
              guildId: interaction.guild.id,
              tracks: json.tracks.map((t) => ({
                title: t.title ?? 'Unknown',
                author: t.author ?? 'Unknown',
                identifier: t.identifier ?? 'unknown',
                uri: t.uri ?? null,
                durationMs: t.durationMs ?? 0,
                sourceName: t.sourceName ?? null
              }))
            });
            await respond(interaction, { content: `📥 Imported **${json.tracks.length}** tracks into **${imported.name}**.`, flags: EphemeralFlags });
            return;
          }
          const resolved = await ctx.engine.resolve(url!, { id: userId, username: interaction.user.username });
          if (!resolved.tracks.length) {
            await respond(interaction, { content: 'Could not resolve that playlist URL.', flags: EphemeralFlags });
            return;
          }
          const imported = await ctx.db.playlists.importPlaylist(userId, {
            name: resolved.playlistName ?? 'Imported playlist',
            guildId: interaction.guild.id,
            tracks: resolved.tracks.slice(0, 200).map((t) => ({
              title: t.info.title,
              author: t.info.author,
              identifier: t.info.identifier,
              uri: t.info.uri ?? null,
              coverUrl: t.info.artworkUrl ?? null,
              durationMs: t.info.durationMs,
              sourceName: t.info.sourceName ?? null
            }))
          });
          await respond(interaction, { content: `📥 Imported **${imported.trackCount}** tracks into **${imported.name}**.`, flags: EphemeralFlags });
          return;
        }
        case 'health': {
          const playlist = await resolvePlaylist();
          if (!playlist) {
            await respond(interaction, { content: 'Playlist not found in your library.', flags: EphemeralFlags });
            return;
          }
          const { issues } = await ctx.db.playlists.health(playlist.id, userId);
          await respond(interaction, { ...v2Payload([premiumPlaylistHealth(playlist, issues, ctx.emoji)]), flags: EphemeralFlags });
          return;
        }
        default:
          await respond(interaction, { content: 'Unknown subcommand.', flags: EphemeralFlags });
      }
    } catch (error) {
      const message = (error as Error).message;
      const friendly =
        message.includes('Forbidden') ? 'You do not have access to that playlist.'
        : message.includes('limit') ? message
        : 'Something went wrong with that playlist action.';
      await respond(interaction, { content: friendly, flags: EphemeralFlags });
    }
  }
};

/** Autocomplete for playlist names — only the user's own library is searched. */
export async function playlistAutocomplete(
  interaction: import('discord.js').AutocompleteInteraction,
  ctx: CommandContext
): Promise<void> {
  const focused = interaction.options.getFocused(true);
  if (focused.name !== 'playlist') {
    await interaction.respond([]);
    return;
  }
  const list = await ctx.db.playlists.listForUser(interaction.user.id);
  const query = String(focused.value ?? '').toLowerCase();
  const matches = list.filter((p) => p.name.toLowerCase().includes(query)).slice(0, 25);
  await interaction.respond(matches.map((p) => ({ name: truncate(`${p.name} · ${p.trackCount} tracks`, 100), value: p.name })));
}
