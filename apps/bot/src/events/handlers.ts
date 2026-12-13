import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Events,
  type Client,
  type GuildMember,
  type Interaction,
  type VoiceState,
  ActivityType
} from 'discord.js';
import type { Player } from 'lavalink-client';
import type { CommandContext } from '../commands/types.js';
import { commandMap } from '../commands/index.js';
import { playlistAutocomplete } from '../commands/playlists/playlist.js';
import { EphemeralFlags, respond } from '../utils/discord.js';
import type { LavalinkGateway } from '../music/lavalink-gateway.js';
import { buildNowPlayingActivity, maybeUpdateVoiceStatus } from '../services/presence.js';

/**
 * Discord event wiring.
 *
 * Every handler is defensive: a single failing guild must never take down the
 * gateway connection. Errors are logged with context and interactions always
 * receive a response (no "This interaction failed").
 */

export interface EventDeps {
  client: Client;
  gateway: LavalinkGateway;
  ctx: CommandContext;
  controller?: import('../player/controller.js').NowPlayingController;
}

export function registerEvents({ client, gateway, ctx, controller }: EventDeps): void {
  const { engine, log } = ctx;

  // The live player card follows real snapshot changes, throttled per guild.
  if (controller) {
    engine.subscribe((snapshot) => {
      if (!snapshot.current) return;
      void controller.refresh(snapshot.guildId, { snapshot }).catch((error) =>
        log.debug({ err: (error as Error).message }, 'controller refresh failed')
      );
    });
  }

  client.once(Events.ClientReady, async (readyClient) => {
    log.info({ user: readyClient.user.tag, guilds: readyClient.guilds.cache.size }, 'MELO is ready');
    gateway.init(readyClient.user.id);
    readyClient.user.setPresence({
      status: 'online',
      activities: [{ name: 'Your Music. Your Space. Your Sound.', type: ActivityType.Custom } as never]
    });
    // start presence refresh loop
    startPresenceLoop(readyClient, ctx);
    // lazily restore sessions that were interrupted by a restart
    for (const guild of readyClient.guilds.cache.values()) {
      const restored = await engine
        .restoreSession(guild.id, async (channelId) => {
          const channel = await guild.channels.fetch(channelId).catch(() => null);
          return Boolean(channel && channel.isVoiceBased());
        })
        .catch(() => false);
      if (restored) log.info({ guildId: guild.id }, 'restored music session');
    }
  });

  client.on(Events.GuildCreate, async (guild) => {
    await ctx.db.guilds
      .upsert({
        id: guild.id,
        name: guild.name,
        iconHash: guild.icon,
        ownerId: guild.ownerId,
        memberCount: guild.memberCount
      })
      .catch((error) => log.warn({ err: (error as Error).message }, 'failed to persist guild'));
  });

  client.on(Events.GuildDelete, async (guild) => {
    await ctx.db.guilds.remove(guild.id).catch(() => undefined);
    await engine.destroySession(guild.id).catch(() => undefined);
  });

  client.on(Events.InteractionCreate, async (interaction: Interaction) => {
    try {
      if (interaction.isAutocomplete()) {
        if (interaction.commandName === 'playlist') await playlistAutocomplete(interaction, ctx);
        else await interaction.respond([]);
        return;
      }
      if (interaction.isChatInputCommand()) {
        const command = commandMap.get(interaction.commandName);
        if (!command) return;
        await runWithCooldown(interaction, ctx, () => command.execute(interaction, ctx));
        return;
      }
      if (interaction.isButton()) {
        if (interaction.customId.startsWith('help:')) {
          await interaction.reply({ content: `MELO v${ctx.config.version} · ${ctx.config.publicUrl}`, flags: EphemeralFlags });
          return;
        }
        if (interaction.customId.startsWith('pl:')) {
          await handlePlaylistButton(interaction, ctx);
          return;
        }
        if (interaction.customId.startsWith('history:')) {
          await handleHistoryButton(interaction, ctx);
          return;
        }
        if (interaction.customId.startsWith('discover:')) {
          await handleDiscoverButton(interaction, ctx);
          return;
        }
        if (interaction.customId.startsWith('search:pick:')) {
          await handleSearchPick(interaction, ctx);
          return;
        }
        await ctx.panels.handleButton(interaction);
        return;
      }
      if (interaction.isStringSelectMenu()) {
        if (interaction.customId === 'eq:preset') return await ctx.panels.handleEqPreset(interaction);
        if (interaction.customId === 'eq:band') return await ctx.panels.handleEqBand(interaction);
        if (interaction.customId.startsWith('queue:select')) return await ctx.panels.handleQueueSelect(interaction);
        if (interaction.customId === 'playlist:open') {
          await ctx.panels.handlePlaylistSelect(interaction);
        }
        return;
      }
      if (interaction.isModalSubmit()) {
        await ctx.panels.handleModal(interaction);
      }
    } catch (error) {
      log.error({ err: (error as Error).message, interaction: interaction.type }, 'interaction failed');
      await safeErrorReply(interaction);
    }
  });

  client.on(Events.VoiceStateUpdate, async (oldState: VoiceState, newState: VoiceState) => {
    try {
      await handleVoiceState(oldState, newState, ctx, client);
    } catch (error) {
      log.warn({ err: (error as Error).message }, 'voice state handling failed');
    }
  });

  // ── Lavalink player events ────────────────────────────────────────────
  gateway.manager.on('trackStart', async (player: Player, track) => {
    const guild = client.guilds.cache.get(player.guildId);
    if (!guild) return;
    const session = engine.getSession(player.guildId);
    if (session) {
      const raw = track as unknown as { info?: { title?: string; author?: string; artworkUrl?: string } };
      session.currentTrack = (await gateway.currentTrack(player.guildId)) ?? session.currentTrack;
      session.trackStartedAt = Date.now();
      void raw;
    }
    await refreshPresenceForGuild(player.guildId, ctx);
    maybeUpdateVoiceStatus(player, ctx, client).catch(() => undefined);
    const textChannelId = session?.textChannelId;
    if (controller && textChannelId) {
      await controller.publish(player.guildId, textChannelId).catch((error) =>
        log.debug({ err: (error as Error).message }, 'controller publish failed')
      );
    }
  });

  gateway.manager.on('trackEnd', async (player: Player) => {
    // engine decides repeat/autoplay/stop; Lavalink plays queue tracks itself
    if (player.queue.tracks.length === 0) {
      await engine.handleTrackEnd(player.guildId, 'finished').catch((error) => {
        log.warn({ err: (error as Error).message }, 'track end handling failed');
      });
      await refreshPresenceForGuild(player.guildId, ctx);
    }
  });

  gateway.manager.on('trackError', async (player: Player, track, payload) => {
    log.warn({ guildId: player.guildId, err: payload?.exception?.message }, 'track error');
    const session = engine.getSession(player.guildId);
    if (session?.textChannelId) {
      const channel = client.channels.cache.get(session.textChannelId);
      if (channel?.isSendable()) {
        const title = (track as unknown as { info?: { title?: string } })?.info?.title ?? 'Unknown track';
        await channel
          .send({ content: `⚠️ Could not play **${title}** — skipping. \`${(payload?.exception?.message ?? 'unknown error').slice(0, 200)}\`` })
          .catch(() => undefined);
      }
    }
  });

  gateway.manager.on('queueEnd', async (player: Player) => {
    await engine.handleTrackEnd(player.guildId, 'finished').catch(() => undefined);
    await refreshPresenceForGuild(player.guildId, ctx);
  });

  gateway.manager.on('playerDisconnect', async (player: Player) => {
    log.info({ guildId: player.guildId }, 'player disconnected from voice');
    await engine.persistSession(player.guildId).catch(() => undefined);
  });

  gateway.manager.on('playerDestroy', async (player: Player, reason?: string) => {
    log.info({ guildId: player.guildId, reason }, 'player destroyed');
  });
}

async function handleVoiceState(oldState: VoiceState, newState: VoiceState, ctx: CommandContext, client: Client): Promise<void> {
  const { engine } = ctx;
  const botId = newState.client.user!.id;
  const guild = newState.guild;
  const session = engine.getSession(guild.id);

  // bot moved/disconnected
  if (newState.id === botId) {
    if (oldState.channelId && !newState.channelId) {
      // kicked or disconnected
      if (session) {
        await engine.persistSession(guild.id).catch(() => undefined);
        const channel = session.textChannelId ? client.channels.cache.get(session.textChannelId) : null;
        if (channel?.isSendable()) {
          await channel.send({ content: '👋 I was disconnected from the voice channel. Use **/play** to start again.' }).catch(() => undefined);
        }
      }
      return;
    }
    if (newState.channelId && oldState.channelId && newState.channelId !== oldState.channelId) {
      if (session) {
        session.voiceChannelId = newState.channelId;
        session.voiceChannelName = newState.channel?.name ?? null;
      }
    }
    return;
  }

  const channel = newState.channel ?? oldState.channel;
  if (!session || !channel || channel.id !== session.voiceChannelId) return;

  const humans = channel.members.filter((member: GuildMember) => !member.user.bot);
  engine.setListeners(guild.id, humans.map((m) => m.id));

  if (humans.size === 0) {
    const config = await ctx.guildConfigs.get(guild.id);
    if (config.twentyFourSeven) return;
    if (oldState.channelId === channel.id && !newState.channelId) {
      // wait grace period so brief disconnects don't kill the session
      setTimeout(async () => {
        const liveChannel = guild.channels.cache.get(channel.id);
        if (!liveChannel || !liveChannel.isVoiceBased()) return;
        const stillEmpty = liveChannel.members.filter((m: GuildMember) => !m.user.bot).size === 0;
        const current = engine.getSession(guild.id);
        if (stillEmpty && current) {
          await engine.destroySession(guild.id).catch(() => undefined);
          const textChannel = current.textChannelId ? client.channels.cache.get(current.textChannelId) : null;
          if (textChannel?.isSendable()) {
            await textChannel.send({ content: '👋 Everyone left the voice channel — session saved and disconnected. Rejoin anytime.' }).catch(() => undefined);
          }
        }
      }, 45_000);
    }
  }
}

const cooldowns = new Map<string, number>();

async function runWithCooldown(
  interaction: import('discord.js').ChatInputCommandInteraction,
  ctx: CommandContext,
  run: () => Promise<void>
): Promise<void> {
  const key = `${interaction.user.id}:${interaction.commandName}`;
  const last = cooldowns.get(key) ?? 0;
  const now = Date.now();
  const cooldownMs = interaction.commandName === 'play' ? 1000 : 750;
  if (now - last < cooldownMs) {
    await interaction.reply({ content: 'Slow down a moment — that command is on cooldown.', flags: EphemeralFlags }).catch(() => undefined);
    return;
  }
  cooldowns.set(key, now);
  if (cooldowns.size > 5000) {
    for (const [k, v] of cooldowns) if (now - v > 60_000) cooldowns.delete(k);
  }
  try {
    await run();
  } catch (error) {
    ctx.log.error({ err: (error as Error).message, command: interaction.commandName, guildId: interaction.guildId }, 'command failed');
    await safeErrorReply(interaction);
  }
}

async function safeErrorReply(interaction: Interaction): Promise<void> {
  if (!interaction.isRepliable()) return;
  const payload = { content: 'Something went wrong. The incident was logged — please try again.', flags: EphemeralFlags } as never;
  try {
    if (interaction.deferred) await interaction.editReply({ content: 'Something went wrong. The incident was logged — please try again.' } as never);
    else if (interaction.replied) await interaction.followUp(payload);
    else await interaction.reply(payload);
  } catch {
    // interaction token expired — nothing else to do
  }
}

async function handlePlaylistButton(interaction: import('discord.js').ButtonInteraction, ctx: CommandContext): Promise<void> {
  const [area, action, id] = interaction.customId.split(':');
  if (area !== 'pl' || !action) return;
  if (action === 'cancel') {
    await interaction.update({ content: 'Cancelled.', embeds: [], components: [] });
    return;
  }
  if (action === 'delete') {
    const playlist = await ctx.db.playlists.get(id!);
    if (!playlist) {
      await interaction.reply({ content: 'Playlist no longer exists.', flags: EphemeralFlags });
      return;
    }
    await ctx.db.playlists.delete(id!, interaction.user.id);
    await interaction.update({ content: `🗑️ Deleted **${playlist.name}**.`, embeds: [], components: [] });
    return;
  }
  const detail = await ctx.db.playlists.detail(id!, interaction.user.id);
  const member = interaction.member && 'roles' in interaction.member ? (interaction.member as GuildMember) : null;
  const channelId = member?.voice.channelId;
  if (!channelId) {
    await interaction.reply({ content: 'Join a voice channel first.', flags: EphemeralFlags });
    return;
  }
  const result = await ctx.engine.playResolved({
    guildId: interaction.guild!.id,
    guildName: interaction.guild!.name,
    voiceChannelId: channelId,
    textChannelId: interaction.channelId,
    requester: { id: interaction.user.id, username: interaction.user.username },
    tracks: detail.tracks.map((t) => ({
      encoded: null,
      info: { identifier: t.identifier, title: t.title, author: t.author, durationMs: t.durationMs, uri: t.uri, artworkUrl: t.coverUrl, sourceName: t.sourceName },
      requester: { id: interaction.user.id, username: interaction.user.username },
      key: `${t.sourceName ?? 'unknown'}:${t.identifier}`
    })),
    shuffle: action === 'shuffle'
  });
  await interaction.reply({ content: `🎶 Queued **${result.queued}** tracks from **${detail.name}**${action === 'shuffle' ? ' (shuffled)' : ''}.`, flags: EphemeralFlags });
}

/** Queue a search result by re-resolving its query and taking the same slot. */
async function handleSearchPick(interaction: import('discord.js').ButtonInteraction, ctx: CommandContext): Promise<void> {
  const parts = interaction.customId.split(':');
  const index = Number(parts[2]);
  const query = parts.slice(3).join(':').trim();
  const member = interaction.member && 'roles' in interaction.member ? (interaction.member as GuildMember) : null;
  const channelId = member?.voice.channelId;
  if (!query) {
    await interaction.reply({ content: 'That search expired — run **/search** again.', flags: EphemeralFlags });
    return;
  }
  if (!channelId) {
    await interaction.reply({ content: 'Join a voice channel first, then pick a result.', flags: EphemeralFlags });
    return;
  }
  const requester = { id: interaction.user.id, username: interaction.user.username, avatarUrl: null };
  const resolved = await ctx.engine.resolve(query, requester).catch(() => ({ tracks: [] as never[] }));
  const chosen = resolved.tracks[Number.isFinite(index) ? index : 0];
  if (!chosen) {
    await interaction.reply({ content: 'That result is no longer available — run **/search** again.', flags: EphemeralFlags });
    return;
  }
  const played = await ctx.engine
    .playResolved({
      guildId: interaction.guild!.id,
      guildName: interaction.guild!.name,
      guildIconUrl: interaction.guild!.iconURL() ?? null,
      voiceChannelId: channelId,
      textChannelId: interaction.channelId,
      requester,
      tracks: [{ ...chosen, requester, key: `${chosen.info.sourceName}:${chosen.info.identifier}` }]
    })
    .catch(() => null);
  if (!played) {
    await interaction.reply({ content: 'Could not queue that track right now.', flags: EphemeralFlags });
    return;
  }
  await interaction.reply({
    content: `🎶 Queued **${chosen.info.title}** — ${chosen.info.author}. ${played.queued} track${played.queued === 1 ? '' : 's'} added.`,
    flags: EphemeralFlags
  });
}

async function handleHistoryButton(interaction: import('discord.js').ButtonInteraction, ctx: CommandContext): Promise<void> {
  const [, action, value] = interaction.customId.split(':');
  if (action === 'cancel') {
    await interaction.update({ content: 'History kept.', embeds: [], components: [] });
    return;
  }
  if (action === 'clear') {
    const removed = await ctx.db.music.clearHistory(interaction.user.id);
    await interaction.update({ content: `🗑️ Deleted **${removed}** history entries.`, embeds: [], components: [] });
    return;
  }
  if (action === 'page') {
    const page = Number(value);
    const { items, total } = await ctx.db.music.history(interaction.user.id, page, 10);
    const { premiumHistory } = await import('../player/premium-commands.js');
    const { v2Payload } = await import('../player/design.js');
    const timeAgo = (ts: number) => {
      const diff = Date.now() - ts;
      const minutes = Math.floor(diff / 60000);
      if (minutes < 60) return `${Math.max(1, minutes)}m ago`;
      if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
      return `${Math.floor(minutes / 1440)}d ago`;
    };
    await interaction.update(
      v2Payload([
        premiumHistory(items, total, page, ctx.emoji, timeAgo),
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setStyle(ButtonStyle.Secondary).setCustomId(`history:page:${Math.max(0, page - 1)}`).setLabel('Previous').setDisabled(page <= 0),
          new ButtonBuilder().setStyle(ButtonStyle.Secondary).setCustomId(`history:page:${page + 1}`).setLabel('Next').setDisabled((page + 1) * 10 >= total)
        )
      ]) as never
    );
  }
}

async function handleDiscoverButton(interaction: import('discord.js').ButtonInteraction, ctx: CommandContext): Promise<void> {
  const [, action, arg] = interaction.customId.split(':');
  const member = interaction.member && 'roles' in interaction.member ? (interaction.member as GuildMember) : null;
  if (action === 'moods') {
    const { moodControlRows, premiumMoodGrid } = await import('../player/premium-commands.js');
    const { v2Payload } = await import('../player/design.js');
    const { MOODS } = await import('@melo/shared');
    await interaction.update(
      v2Payload([
        premiumMoodGrid(ctx.emoji, Object.values(MOODS).map((m) => ({ key: m.key, label: m.label, emoji: m.emoji, blurb: m.blurb }))),
        ...moodControlRows()
      ]) as never
    );
    return;
  }
  if (action === 'mood' && arg) {
    const mix = await ctx.discovery.moodMix(arg as import('@melo/shared').MoodKey, interaction.user.id);
    const channelId = member?.voice.channelId;
    if (!channelId) {
      await interaction.reply({ content: 'Join a voice channel to start a mood mix.', flags: EphemeralFlags });
      return;
    }
    if (!mix.tracks.length) {
      await interaction.reply({ content: 'Could not resolve that mood mix right now.', flags: EphemeralFlags });
      return;
    }
    const result = await ctx.engine.playResolved({
      guildId: interaction.guild!.id,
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
    await interaction.reply({ content: `🌈 Queued **${result.queued}** tracks for that mood.`, flags: EphemeralFlags });
    return;
  }
  const result = await ctx.discovery.forUser(interaction.user.id, { limit: 8 });
  const { premiumDiscovery } = await import('../player/premium-panels.js');
  const { v2Payload } = await import('../player/design.js');
  const channelId = member?.voice.channelId;
  if ((action === 'mix' || action === 'similar') && channelId && result.recommendations.length) {
    const played = await ctx.engine.playResolved({
      guildId: interaction.guild!.id,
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
    await interaction.reply({ content: `✨ Queued **${played.queued}** recommendations. ${result.basis}`, flags: EphemeralFlags });
    return;
  }
  await interaction.update(
    v2Payload([
      ...premiumDiscovery(result.recommendations.map((r) => ({ title: r.title, author: r.author, reason: r.reason })), result.basis, ctx.emoji)
    ]) as never
  );
}

async function refreshPresenceForGuild(guildId: string, ctx: CommandContext): Promise<void> {
  const session = ctx.engine.getSession(guildId);
  if (!session) return;
  buildNowPlayingActivity(session);
}

function startPresenceLoop(client: Client, ctx: CommandContext): void {
  // every 30s keep the dashboard/voice status fresh without hammering Discord
  setInterval(() => {
    for (const session of ctx.engine.listSessions()) {
      const activity = buildNowPlayingActivity(session);
      if (activity) ctx.log.debug({ guildId: session.guildId, activity: activity.name }, 'presence tick');
    }
    const active = ctx.engine.listSessions().filter((s) => s.currentTrack).length;
    client.user?.setPresence({
      status: 'online',
      activities: [
        active > 0
          ? ({ name: `${active} session${active === 1 ? '' : 's'} playing`, type: ActivityType.Watching } as never)
          : ({ name: 'Your Music. Your Space. Your Sound.', type: ActivityType.Custom } as never)
      ]
    });
  }, 30_000).unref();
}
