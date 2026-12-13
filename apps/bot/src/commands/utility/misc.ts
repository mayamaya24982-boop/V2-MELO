import { ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, version as djsVersion } from 'discord.js';
import { MELO_TAGLINE, MELO_VERSION, formatDurationShort, truncate } from '@melo/shared';
import type { Command, CommandContext } from '../types.js';
import { EphemeralFlags, deferEphemeral, respond } from '../../utils/discord.js';
import { premiumDeveloper, premiumPing, premiumPremiumCard } from '../../player/premium-commands.js';
import { premiumAbout, premiumHelp, premiumSettings, premiumVoiceStatus } from '../../player/premium-commands.js';
import { card, text, v2Payload } from '../../player/design.js';

/** Utility + info command surfaces. */

export const helpCommand: Command = {
  data: new SlashCommandBuilder().setName('help').setDescription('Everything MELO can do'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setLabel('Dashboard').setStyle(ButtonStyle.Link).setURL(ctx.config.publicUrl),
      new ButtonBuilder().setLabel('Invite MELO').setStyle(ButtonStyle.Link).setURL(`https://discord.com/oauth2/authorize?client_id=${interaction.client.user.id}&permissions=277083450689&scope=bot%20applications.commands`),
      new ButtonBuilder().setCustomId('help:about').setStyle(ButtonStyle.Secondary).setLabel('About')
    );
    const groups = [
      { title: 'Playback', icon: '🎵', commands: ['/play', '/pause', '/resume', '/skip', '/previous', '/stop', '/nowplaying', '/seek', '/volume', '/loop', '/shuffle', '/join', '/leave'] },
      { title: 'Queue & playlists', icon: '📜', commands: ['/queue', '/playlist', '/favourite', '/history', '/stats', '/bookmark'] },
      { title: 'Audio studio', icon: '🎛️', commands: ['/equalizer', '/studio', '/lyrics'] },
      { title: 'Discovery', icon: '🧭', commands: ['/discover', '/moods', '/autoplay'] },
      { title: 'Server', icon: '⚙️', commands: ['/settings', '/help', '/melo', '/ping', '/premium'] }
    ];
    await respond(interaction, { ...v2Payload([premiumHelp(ctx.emoji, groups), row]), flags: EphemeralFlags });
  }
};

export const aboutCommand: Command = {
  data: new SlashCommandBuilder().setName('melo').setDescription('About MELO, live statistics and links'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const counts = await ctx.db.guilds.platformCounts().catch(() => ({ guilds: interaction.client.guilds.cache.size, users: 0, playlists: 0 }));
    const uptime = formatDurationShort(Date.now() - ctx.config.startedAt);
    const card = premiumAbout(
      {
        guilds: interaction.client.guilds.cache.size,
        users: counts.users,
        playlists: counts.playlists,
        uptime,
        version: ctx.config.version,
        nodes: ctx.gateway ? (await ctx.gateway.nodeHealth().catch(() => [])).length : 0
      },
      ctx.emoji
    );
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setLabel('Dashboard').setStyle(ButtonStyle.Link).setURL(ctx.config.publicUrl),
      new ButtonBuilder().setLabel('Support').setStyle(ButtonStyle.Link).setURL(`${ctx.config.publicUrl}/support`),
      new ButtonBuilder().setLabel('Privacy').setStyle(ButtonStyle.Link).setURL(`${ctx.config.publicUrl}/privacy`),
      new ButtonBuilder().setCustomId('melo:developer').setStyle(ButtonStyle.Secondary).setLabel('Developer')
    );
    await respond(interaction, { ...v2Payload([card, row]), flags: EphemeralFlags });
  }
};

export const premiumCommand: Command = {
  data: new SlashCommandBuilder().setName('premium').setDescription('What premium means in MELO (honest version)'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    await respond(interaction, { ...v2Payload([premiumPremiumCard(ctx.emoji)]), flags: EphemeralFlags });
  }
};

export const pingCommand: Command = {
  data: new SlashCommandBuilder().setName('ping').setDescription('Show bot latency and audio node health'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const nodes = await ctx.gateway.nodeHealth().catch(() => []);
    const db = await ctx.db.healthcheck();
    await respond(interaction, {
      ...v2Payload([
        premiumPing(
          {
            gatewayMs: interaction.client.ws.ping,
            database: db,
            nodes,
            version: MELO_VERSION,
            djsVersion
          },
          ctx.emoji
        )
      ]),
      flags: EphemeralFlags
    });
  }
};

export const statusCommand: Command = {
  data: new SlashCommandBuilder().setName('status').setDescription('Voice session status and audio preset'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (!interaction.guildId) {
      await respond(interaction, { content: 'Run this inside a server.', flags: EphemeralFlags });
      return;
    }
    const snapshot = await ctx.engine.snapshot(interaction.guildId);
    if (!snapshot) {
      await respond(interaction, { content: 'No active voice session — use **/play** or **/join**.', flags: EphemeralFlags });
      return;
    }
    const config = await ctx.guildConfigs.get(interaction.guildId);
    await respond(interaction, { ...v2Payload([premiumVoiceStatus(snapshot, config, ctx.emoji)]), flags: EphemeralFlags });
  }
};

export const settingsCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('settings')
    .setDescription('Server music configuration')
    .addSubcommand((s) => s.setName('view').setDescription('Show current configuration'))
    .addSubcommand((s) =>
      s
        .setName('dj-role')
        .setDescription('Set (or clear) DJ roles')
        .addRoleOption((o) => o.setName('role').setDescription('DJ role — omit to clear').setRequired(false))
    )
    .addSubcommand((s) =>
      s
        .setName('default-volume')
        .setDescription('Set the default join volume')
        .addIntegerOption((o) => o.setName('percent').setDescription('0-200').setMinValue(0).setMaxValue(200).setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName('max-queue')
        .setDescription('Set the maximum queue size')
        .addIntegerOption((o) => o.setName('size').setDescription('1-5000').setMinValue(1).setMaxValue(5000).setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName('fair-queue')
        .setDescription('Enable or disable the fairness engine')
        .addBooleanOption((o) => o.setName('enabled').setDescription('Fair queue on/off').setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName('autoplay-default')
        .setDescription('Default autoplay for new sessions')
        .addBooleanOption((o) => o.setName('enabled').setDescription('On/off').setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName('request-channel')
        .setDescription('Only allow requests in one channel')
        .addChannelOption((o) => o.setName('channel').setDescription('Request channel — omit to clear').setRequired(false))
    )
    .addSubcommand((s) =>
      s
        .setName('247')
        .setDescription('Stay in the voice channel when empty')
        .addBooleanOption((o) => o.setName('enabled').setDescription('24/7 on/off').setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName('dj-only')
        .setDescription('Restrict playback controls to DJ roles')
        .addBooleanOption((o) => o.setName('enabled').setDescription('On/off').setRequired(true))
    ),

  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const allowed = await ctx.permissions.assertControl(interaction, 'settings');
    if (!allowed.ok) {
      await respond(interaction, { content: allowed.message, flags: EphemeralFlags });
      return;
    }
    const guildId = interaction.guildId!;
    const sub = interaction.options.getSubcommand(true);
    const changes: string[] = [];
    switch (sub) {
      case 'view':
        break;
      case 'dj-role': {
        const role = interaction.options.getRole('role');
        await ctx.guildConfigs.update(guildId, { djRoleIds: role ? [role.id] : [] });
        changes.push(role ? `DJ role set to **${role.name}**` : 'DJ role cleared');
        break;
      }
      case 'default-volume': {
        const percent = interaction.options.getInteger('percent', true);
        await ctx.guildConfigs.update(guildId, { defaultVolume: percent });
        changes.push(`Default volume set to **${percent}%**`);
        break;
      }
      case 'max-queue': {
        const size = interaction.options.getInteger('size', true);
        await ctx.guildConfigs.update(guildId, { maxQueueSize: size });
        changes.push(`Max queue size set to **${size}**`);
        break;
      }
      case 'fair-queue': {
        const enabled = interaction.options.getBoolean('enabled', true);
        await ctx.guildConfigs.update(guildId, { fairQueueEnabled: enabled });
        changes.push(`Fair queue **${enabled ? 'enabled' : 'disabled'}**`);
        break;
      }
      case 'autoplay-default': {
        const enabled = interaction.options.getBoolean('enabled', true);
        await ctx.guildConfigs.update(guildId, { autoplayDefault: enabled });
        changes.push(`Autoplay default **${enabled ? 'on' : 'off'}**`);
        break;
      }
      case 'request-channel': {
        const channel = interaction.options.getChannel('channel');
        await ctx.guildConfigs.update(guildId, { requestChannelId: channel?.id ?? null });
        changes.push(channel ? `Requests restricted to <#${channel.id}>` : 'Request channel restriction cleared');
        break;
      }
      case '247': {
        const enabled = interaction.options.getBoolean('enabled', true);
        await ctx.guildConfigs.update(guildId, { twentyFourSeven: enabled });
        changes.push(`24/7 mode **${enabled ? 'enabled' : 'disabled'}**`);
        break;
      }
      case 'dj-only': {
        const enabled = interaction.options.getBoolean('enabled', true);
        await ctx.guildConfigs.update(guildId, { restrictToDj: enabled });
        changes.push(`DJ-only controls **${enabled ? 'enabled' : 'disabled'}**`);
        break;
      }
      default:
        break;
    }
    const config = await ctx.guildConfigs.get(guildId);
    const body = changes.length
      ? v2Payload([premiumSettings(config, ctx.emoji), card(0x34d399, text(changes.map((change) => `✅ ${change}`).join('\n')))])
      : v2Payload([premiumSettings(config, ctx.emoji)]);
    await respond(interaction, { ...body, flags: EphemeralFlags });
    await ctx.db.guilds.logAction({ guildId, actorId: interaction.user.id, action: `settings.${sub}`, detail: changes.join('; ') }).catch(() => undefined);
  }
};

export const developerCommand: Command = {
  data: new SlashCommandBuilder().setName('developer').setDescription('Live service health (operators only)'),
  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    if (ctx.config.ownerIds.length && !ctx.config.ownerIds.includes(interaction.user.id)) {
      await respond(interaction, { content: 'This diagnostic is limited to MELO operators.', flags: EphemeralFlags });
      return;
    }
    const nodes = await ctx.gateway.nodeHealth().catch(() => []);
    const database = await ctx.db.healthcheck();
    const memory = process.memoryUsage().rss / 1024 / 1024;
    await respond(interaction, {
      ...v2Payload([
        premiumDeveloper(
          {
            version: ctx.config.version,
            nodeVersion: process.version,
            uptime: formatDurationShort(Date.now() - ctx.config.startedAt),
            memoryMb: Math.round(memory),
            nodes,
            database
          },
          ctx.emoji
        )
      ]),
      flags: EphemeralFlags
    });
  }
};

export const shortcutsCommand: Command = {
  data: new SlashCommandBuilder()
    .setName('shortcut')
    .setDescription('Personal shortcuts for frequent actions')
    .addSubcommand((s) => s.setName('list').setDescription('List your shortcuts'))
    .addSubcommand((s) =>
      s
        .setName('create')
        .setDescription('Create a shortcut')
        .addStringOption((o) => o.setName('name').setDescription('Shortcut name').setMaxLength(40).setRequired(true))
        .addStringOption((o) =>
          o
            .setName('action')
            .setDescription('What it does')
            .setRequired(true)
            .addChoices(
              { name: 'Play a search query', value: 'play' },
              { name: 'Play a mood mix', value: 'mood' },
              { name: 'Play a playlist', value: 'playlist' },
              { name: 'Apply an audio preset', value: 'preset' }
            )
        )
        .addStringOption((o) => o.setName('value').setDescription('Query / mood / playlist name / preset id').setRequired(true))
    )
    .addSubcommand((s) =>
      s.setName('run').setDescription('Run a shortcut').addStringOption((o) => o.setName('name').setDescription('Shortcut name').setRequired(true))
    )
    .addSubcommand((s) =>
      s.setName('delete').setDescription('Delete a shortcut').addStringOption((o) => o.setName('name').setDescription('Shortcut name').setRequired(true))
    ),

  async execute(interaction, ctx) {
    await deferEphemeral(interaction);
    const sub = interaction.options.getSubcommand(true);
    const userId = interaction.user.id;
    await ctx.db.sql.query('INSERT INTO users (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [userId]);

    if (sub === 'list') {
      const { rows } = await ctx.db.sql.query<{ name: string; action: string; payload: unknown }>(
        'SELECT name, action, payload FROM shortcuts WHERE user_id = $1 ORDER BY created_at DESC',
        [userId]
      );
      await respond(interaction, {
        content: rows.length
          ? `**Your shortcuts**\n${rows.map((r) => `• \`/${r.name}\` → ${r.action}: ${JSON.stringify(r.payload)}`).join('\n')}`
          : 'No shortcuts yet — `/shortcut create` to add one.',
        flags: EphemeralFlags
      });
      return;
    }
    if (sub === 'create') {
      const name = interaction.options.getString('name', true).toLowerCase().replace(/[^a-z0-9-]/g, '');
      const action = interaction.options.getString('action', true);
      const value = interaction.options.getString('value', true);
      if (name.length < 2) {
        await respond(interaction, { content: 'Shortcut names need at least 2 letters/numbers.', flags: EphemeralFlags });
        return;
      }
      await ctx.db.sql.query(
        `INSERT INTO shortcuts (user_id, name, action, payload) VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, name) DO UPDATE SET action = EXCLUDED.action, payload = EXCLUDED.payload`,
        [userId, name, action, JSON.stringify({ value })]
      );
      await respond(interaction, {
        content: `✅ Shortcut \`${name}\` saved. Run it with \`/shortcut run ${name}\` or the dashboard.`,
        flags: EphemeralFlags
      });
      return;
    }
    const name = interaction.options.getString('name', true).toLowerCase();
    if (sub === 'delete') {
      await ctx.db.sql.query('DELETE FROM shortcuts WHERE user_id = $1 AND name = $2', [userId, name]);
      await respond(interaction, { content: `🗑️ Deleted shortcut \`${name}\`.`, flags: EphemeralFlags });
      return;
    }
    const { rows } = await ctx.db.sql.query<{ action: string; payload: unknown }>('SELECT action, payload FROM shortcuts WHERE user_id = $1 AND name = $2', [
      userId,
      name
    ]);
    const shortcut = rows[0];
    if (!shortcut) {
      await respond(interaction, { content: 'Shortcut not found.', flags: EphemeralFlags });
      return;
    }
    const payload = typeof shortcut.payload === 'string' ? JSON.parse(shortcut.payload) : (shortcut.payload as { value?: string });
    const value = payload?.value ?? '';
    const member = interaction.member && 'roles' in interaction.member ? interaction.member : null;
    const channelId = member && 'voice' in member ? member.voice.channelId : null;
    if (shortcut.action === 'preset') {
      await ctx.engine.applyPreset(interaction.guildId!, value);
      await respond(interaction, { content: `🎛️ Applied preset \`${value}\`.`, flags: EphemeralFlags });
      return;
    }
    if (!channelId) {
      await respond(interaction, { content: 'Join a voice channel first.', flags: EphemeralFlags });
      return;
    }
    if (shortcut.action === 'playlist') {
      const list = await ctx.db.playlists.listForUser(userId);
      const playlist = list.find((p) => p.name.toLowerCase() === value.toLowerCase());
      if (!playlist) {
        await respond(interaction, { content: `Playlist **${truncate(value, 60)}** not found.`, flags: EphemeralFlags });
        return;
      }
      const detail = await ctx.db.playlists.detail(playlist.id, userId);
      await ctx.engine.playResolved({
        guildId: interaction.guildId!,
        guildName: interaction.guild!.name,
        voiceChannelId: channelId,
        textChannelId: interaction.channelId,
        requester: { id: userId, username: interaction.user.username },
        tracks: detail.tracks.map((t) => ({
          encoded: null,
          info: { identifier: t.identifier, title: t.title, author: t.author, durationMs: t.durationMs, uri: t.uri, artworkUrl: t.coverUrl, sourceName: t.sourceName },
          requester: { id: userId, username: interaction.user.username },
          key: `${t.sourceName ?? 'unknown'}:${t.identifier}`
        }))
      });
      await respond(interaction, { content: `▶️ Running shortcut — queued **${playlist.name}**.`, flags: EphemeralFlags });
      return;
    }
    if (shortcut.action === 'mood') {
      const mix = await ctx.discovery.moodMix(value as import('@melo/shared').MoodKey, userId);
      if (!mix.tracks.length) {
        await respond(interaction, { content: 'Could not build that mood mix.', flags: EphemeralFlags });
        return;
      }
      await ctx.engine.playResolved({
        guildId: interaction.guildId!,
        guildName: interaction.guild!.name,
        voiceChannelId: channelId,
        textChannelId: interaction.channelId,
        requester: { id: userId, username: interaction.user.username },
        tracks: mix.tracks.map((t) => ({
          encoded: t.encoded,
          info: t.info,
          requester: { id: userId, username: interaction.user.username },
          key: `${t.info.sourceName}:${t.info.identifier}`
        }))
      });
      await respond(interaction, { content: `▶️ Running shortcut — queued **${mix.tracks.length}** ${value} tracks.`, flags: EphemeralFlags });
      return;
    }
    const result = await ctx.engine.play({
      guildId: interaction.guildId!,
      guildName: interaction.guild!.name,
      voiceChannelId: channelId,
      textChannelId: interaction.channelId,
      requester: { id: userId, username: interaction.user.username },
      query: value
    });
    await respond(interaction, { content: `▶️ Running shortcut — queued **${result.added.length}** track(s).`, flags: EphemeralFlags });
  }
};

/** Placeholder export so the index has a stable list even as commands grow. */
export const utilityCommands: Command[] = [
  helpCommand,
  aboutCommand,
  premiumCommand,
  pingCommand,
  statusCommand,
  settingsCommand,
  developerCommand,
  shortcutsCommand
];

export { MELO_TAGLINE };
