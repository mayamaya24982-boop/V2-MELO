import { ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder } from 'discord.js';
import { FALLBACK_ARTWORK, formatDurationShort, truncate } from '@melo/shared';
import type { Command, CommandContext } from '../types.js';
import { EphemeralFlags, deferEphemeral, respond } from '../../utils/discord.js';
import { premiumBookmarks, premiumFavourites, premiumHistory, premiumNotes, premiumProfile, premiumStats } from '../../player/premium-commands.js';
import { v2Payload } from '../../player/design.js';

/** /favourite — toggle or list favourites (private, personal library). */
export const favouriteCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('favourite')
    .setDescription('Save or remove tracks in your personal favourites')
    .addSubcommand((sub) => sub.setName('toggle').setDescription('Add/remove the current track'))
    .addSubcommand((sub) =>
      sub.setName('query').setDescription('Search and toggle a track').addStringOption((o) => o.setName('search').setDescription('Song name or URL').setRequired(true))
    )
    .addSubcommand((sub) => sub.setName('list').setDescription('Show your favourite tracks'))
    .addSubcommand((sub) => sub.setName('play').setDescription('Queue all your favourites'))
    .addSubcommand((sub) => sub.setName('random').setDescription('Play a random favourite')),

  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    await ctx.db.users.upsert({ id: interaction.user.id, username: interaction.user.username, avatarHash: interaction.user.avatar });
    const sub = interaction.options.getSubcommand(true);
    const userId = interaction.user.id;

    if (sub === 'list') {
      const list = await ctx.db.music.listFavourites(userId, 40);
      await respond(interaction, { ...v2Payload([premiumFavourites(list, ctx.emoji)]), flags: EphemeralFlags });
      return;
    }

    if (sub === 'play' || sub === 'random') {
      const list = await ctx.db.music.listFavourites(userId, 100);
      if (!list.length) {
        await respond(interaction, { content: 'You have no favourites yet.', flags: EphemeralFlags });
        return;
      }
      const member = interaction.member && 'roles' in interaction.member ? interaction.member : null;
      const channelId = member && 'voice' in member ? member.voice.channelId : null;
      if (!channelId) {
        await respond(interaction, { content: 'Join a voice channel first.', flags: EphemeralFlags });
        return;
      }
      const chosen = sub === 'random' ? list[Math.floor(Math.random() * list.length)]! : list[0]!;
      const tracks: import('@melo/shared').NormalizedTrack[] = sub === 'random'
        ? [{
            encoded: null,
            info: { identifier: chosen.identifier, title: chosen.title, author: chosen.author, durationMs: chosen.durationMs, uri: chosen.uri, artworkUrl: chosen.coverUrl, sourceName: chosen.sourceName },
            requester: { id: userId, username: interaction.user.username },
            key: `favourite:${chosen.identifier}`
          }]
        : list.map((t) => ({
            encoded: null,
            info: { identifier: t.identifier, title: t.title, author: t.author, durationMs: t.durationMs, uri: t.uri, artworkUrl: t.coverUrl, sourceName: t.sourceName },
            requester: { id: userId, username: interaction.user.username },
            key: `favourite:${t.identifier}`
          }));
      const result = await ctx.engine.playResolved({
        guildId: interaction.guild!.id,
        guildName: interaction.guild!.name,
        voiceChannelId: channelId,
        textChannelId: interaction.channelId,
        requester: { id: userId, username: interaction.user.username },
        tracks
      });
      await respond(interaction, {
        content: sub === 'random' ? `🎲 Playing a random favourite: **${truncate(chosen.title, 80)}**` : `💜 Queued **${result.queued}** favourite tracks.`,
        flags: EphemeralFlags
      });
      return;
    }

    // toggle current or searched track
    let target: { title: string; author: string; identifier: string; uri: string | null; coverUrl: string | null; durationMs: number; sourceName: string | null } | null = null;
    if (sub === 'query') {
      const search = interaction.options.getString('search', true);
      const result = await ctx.engine.resolve(search, { id: userId, username: interaction.user.username });
      const first = result.tracks[0];
      if (!first) {
        await respond(interaction, { content: 'No matching track found.', flags: EphemeralFlags });
        return;
      }
      target = {
        title: first.info.title,
        author: first.info.author,
        identifier: first.info.identifier,
        uri: first.info.uri ?? null,
        coverUrl: first.info.artworkUrl ?? null,
        durationMs: first.info.durationMs,
        sourceName: first.info.sourceName ?? null
      };
    } else {
      const snapshot = interaction.guildId ? await ctx.engine.snapshot(interaction.guildId) : null;
      if (!snapshot?.current) {
        await respond(interaction, { content: 'Nothing is playing. Use `/favourite query` to search instead.', flags: EphemeralFlags });
        return;
      }
      target = {
        title: snapshot.current.info.title,
        author: snapshot.current.info.author,
        identifier: snapshot.current.info.identifier,
        uri: snapshot.current.info.uri ?? null,
        coverUrl: snapshot.current.info.artworkUrl ?? null,
        durationMs: snapshot.current.info.durationMs,
        sourceName: snapshot.current.info.sourceName ?? null
      };
    }
    const key = `${target.sourceName ?? 'unknown'}:${target.identifier}`;
    const exists = await ctx.db.music.isFavourite(userId, key);
    if (exists) {
      await ctx.db.music.removeFavourite(userId, key);
      await respond(interaction, { content: `💔 Removed **${truncate(target.title, 80)}** from favourites.`, flags: EphemeralFlags });
    } else {
      await ctx.db.music.addFavourite(userId, {
        trackKey: key,
        title: target.title,
        author: target.author,
        identifier: target.identifier,
        uri: target.uri,
        coverUrl: target.coverUrl,
        durationMs: target.durationMs,
        sourceName: target.sourceName
      });
      await respond(interaction, { content: `💜 Saved **${truncate(target.title, 80)}** to favourites.`, flags: EphemeralFlags });
    }
  }
};

/** /history — personal listening history with pagination. */
export const historyCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('history')
    .setDescription('Your personal listening history')
    .addIntegerOption((o) => o.setName('page').setDescription('Page number').setMinValue(1).setRequired(false))
    .addStringOption((o) => o.setName('search').setDescription('Filter by title or artist').setRequired(false))
    .addBooleanOption((o) => o.setName('clear').setDescription('Delete your entire listening history').setRequired(false)),

  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (interaction.options.getBoolean('clear')) {
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('history:clear').setStyle(ButtonStyle.Danger).setLabel('Confirm delete'),
        new ButtonBuilder().setCustomId('history:cancel').setStyle(ButtonStyle.Secondary).setLabel('Cancel')
      );
      await respond(interaction, { content: 'This deletes **all** of your listening history. Continue?', components: [row.toJSON()], flags: EphemeralFlags });
      return;
    }
    const page = (interaction.options.getInteger('page') ?? 1) - 1;
    const search = interaction.options.getString('search') ?? undefined;
    const { items, total } = await ctx.db.music.history(interaction.user.id, Math.max(0, page), 10, search);
    const timeAgo = (ts: number) => {
      const diff = Date.now() - ts;
      const minutes = Math.floor(diff / 60000);
      if (minutes < 60) return `${Math.max(1, minutes)}m ago`;
      if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
      return `${Math.floor(minutes / 1440)}d ago`;
    };
    const nav = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`history:page:${Math.max(0, page - 1)}`).setStyle(ButtonStyle.Secondary).setEmoji({ name: '◀️' }).setDisabled(page <= 0),
      new ButtonBuilder().setCustomId(`history:page:${page + 1}`).setStyle(ButtonStyle.Secondary).setEmoji({ name: '▶️' }).setDisabled((page + 1) * 10 >= total),
      new ButtonBuilder().setLabel('Dashboard').setStyle(ButtonStyle.Link).setURL(`${ctx.config.publicUrl}/history`)
    );
    await respond(interaction, {
      ...v2Payload([premiumHistory(items, total, Math.max(0, page), ctx.emoji, timeAgo), ...(total > 0 ? [nav] : [])]),
      flags: EphemeralFlags
    });
  }
};

/** /stats — real listening analytics. */
export const statsCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('stats')
    .setDescription('Your listening statistics')
    .addStringOption((o) =>
      o
        .setName('range')
        .setDescription('Time range')
        .addChoices(
          { name: 'This week', value: 'week' },
          { name: 'This month', value: 'month' },
          { name: 'This year', value: 'year' },
          { name: 'All time', value: 'all' }
        )
        .setRequired(false)
    )
    .addUserOption((o) => o.setName('user').setDescription('View another member’s public stats').setRequired(false)),

  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const range = (interaction.options.getString('range') ?? 'month') as 'week' | 'month' | 'year' | 'all';
    const targetUser = interaction.options.getUser('user') ?? interaction.user;
    if (targetUser.id !== interaction.user.id) {
      // Only aggregate, non-identifying stats are shareable.
      const stats = await ctx.db.music.stats(targetUser.id, range);
      await respond(interaction, {
        content: `**${targetUser.displayName ?? targetUser.username}** has listened to **${stats.tracksPlayed}** tracks (${formatDurationShort(stats.totalListeningMs)}) in that period.`,
        flags: EphemeralFlags
      });
      return;
    }
    const stats = await ctx.db.music.stats(targetUser.id, range);
    const label = range === 'all' ? 'all time' : range === 'week' ? 'this week' : range === 'year' ? 'this year' : 'this month';
    await respond(interaction, { ...v2Payload([premiumStats(stats, label, ctx.emoji)]), flags: EphemeralFlags });
  }
};

/** /profile — your music identity. */
export const profileCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('profile')
    .setDescription('Your MELO music profile')
    .addUserOption((o) => o.setName('user').setDescription('View a member profile').setRequired(false)),

  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const target = interaction.options.getUser('user') ?? interaction.user;
    const stats = await ctx.db.music.stats(target.id, 'all');
    await respond(interaction, {
      ...v2Payload([
        premiumProfile(
          { username: target.displayName ?? target.username, avatarUrl: target.displayAvatarURL({ size: 256 }), stats },
          ctx.emoji
        )
      ]),
      flags: EphemeralFlags
    });
  }
};

/** /bookmark — save a track position with an optional note. */
export const bookmarkCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('bookmark')
    .setDescription('Bookmark the current track position')
    .addSubcommand((sub) =>
      sub
        .setName('save')
        .setDescription('Save the current position')
        .addStringOption((o) => o.setName('note').setDescription('Optional note').setMaxLength(200).setRequired(false))
    )
    .addSubcommand((sub) => sub.setName('list').setDescription('List your bookmarks'))
    .addSubcommand((sub) =>
      sub.setName('delete').setDescription('Delete a bookmark').addStringOption((o) => o.setName('id').setDescription('Bookmark id (from list)').setRequired(true))
    )
    .addSubcommand((sub) =>
      sub.setName('play').setDescription('Play a bookmarked track').addStringOption((o) => o.setName('id').setDescription('Bookmark id').setRequired(true))
    ),

  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const sub = interaction.options.getSubcommand(true);
    const userId = interaction.user.id;
    if (sub === 'save') {
      const snapshot = interaction.guildId ? await ctx.engine.snapshot(interaction.guildId) : null;
      if (!snapshot?.current) {
        await respond(interaction, { content: 'Nothing is playing to bookmark.', flags: EphemeralFlags });
        return;
      }
      const bookmark = await ctx.db.music.addBookmark({
        userId,
        title: snapshot.current.info.title,
        author: snapshot.current.info.author,
        identifier: snapshot.current.info.identifier,
        uri: snapshot.current.info.uri ?? null,
        positionMs: snapshot.positionMs,
        note: interaction.options.getString('note')
      });
      await respond(interaction, {
        content: `🔖 Bookmarked **${truncate(snapshot.current.info.title, 70)}** at \`${formatDurationShort(snapshot.positionMs)}\` — id \`${bookmark.id.slice(0, 8)}\`.`,
        flags: EphemeralFlags
      });
      return;
    }
    const bookmarks = await ctx.db.music.listBookmarks(userId);
    if (sub === 'list') {
      await respond(interaction, { ...v2Payload([premiumBookmarks(bookmarks, ctx.emoji)]), flags: EphemeralFlags });
      return;
    }
    const id = interaction.options.getString('id', true);
    const bookmark = bookmarks.find((b) => b.id.startsWith(id));
    if (!bookmark) {
      await respond(interaction, { content: 'Bookmark not found.', flags: EphemeralFlags });
      return;
    }
    if (sub === 'delete') {
      await ctx.db.music.deleteBookmark(userId, bookmark.id);
      await respond(interaction, { content: '🗑️ Bookmark deleted.', flags: EphemeralFlags });
      return;
    }
    // play
    const member = interaction.member && 'roles' in interaction.member ? interaction.member : null;
    const channelId = member && 'voice' in member ? member.voice.channelId : null;
    if (!channelId) {
      await respond(interaction, { content: 'Join a voice channel first.', flags: EphemeralFlags });
      return;
    }
    const result = await ctx.engine.play({
      guildId: interaction.guild!.id,
      guildName: interaction.guild!.name,
      voiceChannelId: channelId,
      textChannelId: interaction.channelId,
      requester: { id: userId, username: interaction.user.username },
      query: bookmark.uri ?? `${bookmark.title} ${bookmark.author}`
    });
    if (bookmark.positionMs > 0 && result.startedNow) {
      await ctx.engine.seek(interaction.guild!.id, bookmark.positionMs).catch(() => undefined);
    }
    await respond(interaction, { content: `▶️ Playing **${truncate(bookmark.title, 70)}** from \`${formatDurationShort(bookmark.positionMs)}\`.`, flags: EphemeralFlags });
  }
};

/** /note — personal notes about tracks. */
export const noteCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('note')
    .setDescription('Save a personal note about the current track or view your notes')
    .addStringOption((o) => o.setName('text').setDescription('The note to save for the current track').setMaxLength(500).setRequired(false)),

  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const text = interaction.options.getString('text');
    const userId = interaction.user.id;
    if (text) {
      const snapshot = interaction.guildId ? await ctx.engine.snapshot(interaction.guildId) : null;
      if (!snapshot?.current) {
        await respond(interaction, { content: 'Play a track first so the note can be attached to it.', flags: EphemeralFlags });
        return;
      }
      await ctx.db.music.upsertNote({
        userId,
        trackKey: snapshot.current.key,
        title: snapshot.current.info.title,
        author: snapshot.current.info.author,
        note: text
      });
      await respond(interaction, { content: `📝 Note saved for **${truncate(snapshot.current.info.title, 70)}**.`, flags: EphemeralFlags });
      return;
    }
    const notes = await ctx.db.music.notes(userId);
    await respond(interaction, { ...v2Payload([premiumNotes(notes, ctx.emoji)]), flags: EphemeralFlags });
  }
};
