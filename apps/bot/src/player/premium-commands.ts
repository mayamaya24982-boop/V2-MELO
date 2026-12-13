import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder
} from 'discord.js';
import { EmojiManager, FILTER_PRESETS, MOODS, escapeMarkdown, formatDuration, formatDurationShort, truncate, type PlayerSnapshot } from '@melo/shared';
import { SectionBuilder } from 'discord.js';
import { artwork, button, card, divider, eyebrow, hero, metric, spacer, SURFACE_ACCENT, text, volumeRail } from './design.js';
import { musicCard } from './premium-panels.js';

/**
 * Premium command-level surfaces.
 *
 * These cover the "one-shot" replies (a queued track, a search result, the
 * library, stats, help) where the reference's card language still applies but
 * there is no persistent panel to refresh.
 */

// ── Play result ──────────────────────────────────────────────────────────

/**
 * Reuse the text body of a music card inside a larger card.
 * Components cannot be nested inside containers, so the child components are
 * lifted out and re-added — the rendering is identical.
 */
function headChildren(component: ContainerBuilder): never[] {
  const json = component.toJSON();
  return (json.components ?? []) as never[];
}

/** Confirmation card after a successful /play — artwork-first, like the player. */
export interface QueuedTrack {
  info: {
    title: string;
    author: string;
    durationMs: number;
    artworkUrl?: string | null;
    albumName?: string | null;
    sourceName?: string | null;
    isStream?: boolean;
  };
}

export function premiumPlayResult(snapshot: PlayerSnapshot, added: QueuedTrack[], emoji: EmojiManager, extra?: { label: string; value: string }): ContainerBuilder {
  const track = added[0];
  const totalMs = added.reduce((sum, item) => sum + (item.info.durationMs || 0), 0);
  const title = track?.info.title ?? 'Queued';
  const artist = track?.info.author ?? 'Unknown artist';

  const head = new SectionBuilder()
    .addTextDisplayComponents(
      text(
        [
          `${eyebrow('queued')}`,
          `### ${escapeMarkdown(truncate(title, 90))}`,
          `${emoji.get('artist')} **${escapeMarkdown(truncate(artist, 60))}**${track?.info.albumName ? ` · *${escapeMarkdown(truncate(track.info.albumName, 40))}*` : ''}`,
          `${metric(track?.info.isStream ? 'LIVE' : formatDuration(track?.info.durationMs ?? 0))}${track?.info.sourceName ? ` · \`${track.info.sourceName}\`` : ''}${extra ? ` · ${escapeMarkdown(extra.label)} ${escapeMarkdown(truncate(extra.value, 50))}` : ''}`
        ].join('\n')
      )
    )
    .setThumbnailAccessory(artwork(track?.info.artworkUrl ?? null, `${title} cover`));

  const queueLine = text(
    [
      `${emoji.get('success')} **${added.length === 1 ? 'Track queued' : `${added.length} tracks queued`}**${added.length > 1 ? ` · ${formatDurationShort(totalMs)} total` : ''}`,
      `${emoji.get('queue')} **${snapshot.queue.length}** in queue · ${emoji.get('clock')} ${formatDuration(snapshot.positionMs)} into the current track`,
      ...(added.length > 1
        ? [
            '',
            ...added
              .slice(1, 6)
              .map((item, index) => `-# **${String(index + 2).padStart(2, '0')}** ${escapeMarkdown(truncate(item.info.title, 54))} · ${metric(formatDuration(item.info.durationMs))}`),
            ...(added.length > 6 ? [`-# …and ${added.length - 6} more`] : [])
          ]
        : [])
    ].join('\n')
  );

  return card(SURFACE_ACCENT.player, head, divider(), queueLine);
}

/** Compact "nothing found" style card. */
export function premiumRetryCard(title: string, lines: string[], emoji: EmojiManager): ContainerBuilder {
  return card(SURFACE_ACCENT.neutral, text([`## ${emoji.get('search')} ${escapeMarkdown(title)}`, '', ...lines].join('\n')));
}

// ── Search results ───────────────────────────────────────────────────────

export interface SearchResultRow {
  title: string;
  author: string;
  durationMs: number;
  artworkUrl?: string | null;
  uri?: string | null;
  source?: string | null;
}

/** Search results as a numbered music-card list + a real select menu. */
export function premiumSearchResults(query: string, results: SearchResultRow[], emoji: EmojiManager): ContainerBuilder {
  const rows = results.slice(0, 8).map((result, index) => {
    const position = String(index + 1).padStart(2, '0');
    return `**${position}** ${escapeMarkdown(truncate(result.title, 60))}\n-# ${escapeMarkdown(truncate(result.author, 36))} · ${metric(formatDuration(result.durationMs))}${result.source ? ` · \`${result.source}\`` : ''}`;
  });
  return card(
    SURFACE_ACCENT.library,
    text(
      [
        `${eyebrow('search')}`,
        `## ${emoji.get('search')} ${escapeMarkdown(truncate(query, 70))}`,
        `-# ${results.length === 0 ? 'No matches' : `${results.length} result${results.length === 1 ? '' : 's'}`} · pick one below to queue it`,
        '',
        rows.length ? rows.join('\n') : `-# ${emoji.get('error')} Nothing matched. Try a different spelling or paste a link.`
      ].join('\n')
    )
  );
}

// ── Library / moods ─────────────────────────────────────────────────────

/** The library front page: browsable shelf tiles, mirroring the reference's grid. */
export function premiumLibrary(emoji: EmojiManager): ContainerBuilder {
  const pills = ['Trending now', 'Top charts', 'Genres', 'Moods', 'New releases', 'Your history'];
  return card(
    SURFACE_ACCENT.library,
    text(
      [
        `${eyebrow('library')}`,
        `## ${emoji.get('headphones')} Music library`,
        '-# Search anything, or start from a shelf.',
        '',
        pills.map((pill) => `▸ **${pill}**`).join('\n'),
        '',
        `-# ${emoji.get('sparkles')} Every shelf resolves live through Lavalink — nothing is pre-baked.`
      ].join('\n')
    )
  );
}

/** Mood tiles as a 2-column text grid (the reference's mood cards). */
export function premiumMoodGrid(emoji: EmojiManager, moods: Array<{ key: string; label: string; emoji: string; blurb: string }>): ContainerBuilder {
  const tiles: string[] = [];
  for (let index = 0; index < moods.length; index += 2) {
    const left = moods[index];
    const right = moods[index + 1];
    const cell = (mood: typeof left) => (mood ? `${mood.emoji} **${mood.label}**\n-# ${truncate(mood.blurb, 46)}` : '');
    tiles.push(`${cell(left).padEnd(0)}${right ? `\n\n${cell(right)}` : ''}`);
  }
  return card(
    SURFACE_ACCENT.discovery,
    text(
      [
        `## ${emoji.get('wave')} Mood mixes`,
        '-# Choose a feeling — MELO builds a playable mix from it.',
        '',
        tiles.join('\n\n')
      ].join('\n')
    )
  );
}

// ── History ──────────────────────────────────────────────────────────────

/** Listening history as a timeline — completed vs skipped at a glance. */
export function premiumHistory(
  items: Array<{ title: string; author: string; playedAt: number; playedMs: number; completed: boolean }>,
  total: number,
  page: number,
  emoji: EmojiManager,
  timeAgo: (ts: number) => string
): ContainerBuilder {
  const rows = items.map(
    (item) =>
      `${item.completed ? emoji.get('success') : emoji.get('skip')} **${escapeMarkdown(truncate(item.title, 54))}**\n-# ${escapeMarkdown(truncate(item.author, 32))} · ${metric(formatDuration(item.playedMs))} · ${timeAgo(item.playedAt)}`
  );
  return card(
    SURFACE_ACCENT.queue,
    text(
      [
        `${eyebrow('history')}`,
        `## ${emoji.get('history')} Recently played`,
        `-# ${total} entr${total === 1 ? 'y' : 'ies'} · page ${page + 1} · only you can see this`,
        '',
        rows.length ? rows.join('\n') : `-# ${emoji.get('sparkles')} Nothing here yet — start a session with **/play**.`
      ].join('\n')
    )
  );
}

// ── Stats ────────────────────────────────────────────────────────────────

/** Three stat tiles with big mono numerals, like the reference's dashboard row. */
export interface StatsShape {
  totalListeningMs: number;
  tracksPlayed: number;
  uniqueTracks: number;
  uniqueArtists: number;
  favouriteSongs: number;
  playlists: number;
  topArtists: Array<{ artist: string; plays: number }>;
  topTracks: Array<{ title: string; author: string; plays: number }>;
}

export function premiumStats(stats: StatsShape, label: string, emoji: EmojiManager): ContainerBuilder {
  const hours = Math.floor(stats.totalListeningMs / 3_600_000);
  const minutes = Math.floor((stats.totalListeningMs % 3_600_000) / 60_000);
  const top = stats.topArtists
    .slice(0, 3)
    .map((artist, index) => `${['🥇', '🥈', '🥉'][index]} ${escapeMarkdown(truncate(artist.artist, 40))} · ${artist.plays}`)
    .join('\n');
  const tracks = stats.topTracks
    .slice(0, 3)
    .map((track, index) => `${['1.', '2.', '3.'][index]} ${escapeMarkdown(truncate(track.title, 44))} · ${track.plays}×`)
    .join('\n');
  return card(
    SURFACE_ACCENT.stats,
    text(
      [
        `${eyebrow('listening stats')}`,
        `## ${emoji.get('stats')} ${escapeMarkdown(label)}`,
        '',
        `${emoji.get('headphones')} **\`${hours}h ${minutes}m\`** listened    ${emoji.get('disc')} **\`${stats.tracksPlayed}\`** tracks    ${emoji.get('playlist')} **\`${stats.playlists}\`** playlists`,
        `${emoji.get('verified')} **\`${stats.uniqueTracks}\`** unique tracks    ${emoji.get('artist')} **\`${stats.uniqueArtists}\`** artists    ${emoji.get('heart')} **\`${stats.favouriteSongs}\`** favourites`,
        ...(top ? ['', `${eyebrow('top artists')}`, top] : []),
        ...(tracks ? ['', `${eyebrow('top tracks')}`, tracks] : [])
      ].join('\n')
    )
  );
}

// ── Profile ──────────────────────────────────────────────────────────────

/** Music identity card: avatar accessory, listening totals and top artists. */
export function premiumProfile(
  profile: { username: string; avatarUrl: string | null; stats: { totalListeningMs: number; tracksPlayed: number; favouriteSongs: number; topArtists: Array<{ artist: string; plays: number }> } },
  emoji: EmojiManager
): ContainerBuilder {
  const hours = Math.floor(profile.stats.totalListeningMs / 3_600_000);
  const minutes = Math.floor((profile.stats.totalListeningMs % 3_600_000) / 60_000);
  const top = profile.stats.topArtists
    .slice(0, 5)
    .map((artist, index) => `-# **${index + 1}.** ${escapeMarkdown(truncate(artist.artist, 40))} · ${artist.plays} plays`)
    .join('\n');
  return card(
    SURFACE_ACCENT.player,
    text(
      [
        `${eyebrow('profile')}`,
        `## ${emoji.get('headphones')} ${escapeMarkdown(truncate(profile.username, 60))}`,
        '',
        `${emoji.get('clock')} **\`${hours}h ${minutes}m\`** listened · ${emoji.get('disc')} **\`${profile.stats.tracksPlayed}\`** tracks · ${emoji.get('heart')} **\`${profile.stats.favouriteSongs}\`** favourites`,
        ...(top ? ['', `${eyebrow('top artists')}`, top] : []),
        '',
        '-# Your numbers, your history — never shared without you asking.'
      ].join('\n')
    )
  );
}

// ── Saved lists (favourites / bookmarks / notes) ─────────────────────────

/** Favourites shelf. */
export function premiumFavourites(
  items: Array<{ title: string; author: string; durationMs: number }>,
  emoji: EmojiManager
): ContainerBuilder {
  const rows = items
    .slice(0, 20)
    .map(
      (item, index) =>
        `**${String(index + 1).padStart(2, '0')}** ${escapeMarkdown(truncate(item.title, 52))}\n-# ${escapeMarkdown(truncate(item.author, 26))} · ${metric(formatDuration(item.durationMs))}`
    );
  return card(
    SURFACE_ACCENT.library,
    text(
      [
        `${eyebrow('favourites')}`,
        `## ${emoji.get('heart')} ${items.length} saved track${items.length === 1 ? '' : 's'}`,
        '',
        rows.length ? rows.join('\n') : `-# ${emoji.get('sparkles')} No favourites yet — use **/favourite toggle** while a track plays.`,
        '',
        '-# Private to you · synced with the dashboard'
      ].join('\n')
    )
  );
}

/** Bookmarks with position + note. */
export function premiumBookmarks(
  items: Array<{ id: string; title: string; author: string; positionMs: number; note?: string | null }>,
  emoji: EmojiManager
): ContainerBuilder {
  const rows = items
    .slice(0, 20)
    .map(
      (item) =>
        `**${escapeMarkdown(truncate(item.title, 55))}** · ${metric(formatDuration(item.positionMs))}\n-# ${escapeMarkdown(truncate(item.author, 25))} · \`${item.id.slice(0, 8)}\`${item.note ? ` · ${escapeMarkdown(truncate(item.note, 60))}` : ''}`
    );
  return card(
    SURFACE_ACCENT.library,
    text(
      [
        `${eyebrow('bookmarks')}`,
        `## ${emoji.get('clock')} ${items.length} bookmark${items.length === 1 ? '' : 's'}`,
        '',
        rows.length ? rows.join('\n') : '-# No bookmarks yet — use **/bookmark save** during playback.'
      ].join('\n')
    )
  );
}

/** Track notes as a quiet reading list. */
export function premiumNotes(
  items: Array<{ title: string; author: string; note: string }>,
  emoji: EmojiManager
): ContainerBuilder {
  const rows = items
    .slice(0, 12)
    .map((item) => `**${escapeMarkdown(truncate(item.title, 50))}** · ${escapeMarkdown(truncate(item.author, 24))}\n-# ${escapeMarkdown(truncate(item.note, 160))}`);
  return card(
    SURFACE_ACCENT.neutral,
    text(
      [
        `${eyebrow('notes')}`,
        `## ${emoji.get('edit')} Your track notes · ${items.length}`,
        '',
        rows.length ? rows.join('\n\n') : '-# No notes yet — **/note text:…** while something plays.'
      ].join('\n')
    )
  );
}

// ── Voice status ─────────────────────────────────────────────────────────

/** Live voice diagnostics: honest latency, listeners and processing state. */
export function premiumVoiceStatus(snapshot: PlayerSnapshot | null, settings: { twentyFourSeven: boolean; autoplayDefault: boolean }, emoji: EmojiManager): ContainerBuilder {
  if (!snapshot?.voiceChannelId) {
    return card(
      SURFACE_ACCENT.neutral,
      text(
        [
          `${eyebrow('voice status')}`,
          `## ${emoji.get('offline')} Not connected`,
          '-# MELO is not in a voice channel in this server.',
          '',
          `-# Audio pipeline · **Lavalink 4.3** · 15-band EQ · ${FILTER_PRESETS.length} presets`
        ].join('\n')
      )
    );
  }
  const latency = snapshot.lavalinkLatencyMs !== null ? `${snapshot.lavalinkLatencyMs} ms` : 'unmeasured';
  const bot = snapshot.botLatencyMs !== null ? `${snapshot.botLatencyMs} ms` : 'unmeasured';
  const section = text(
    [
      `${eyebrow('voice status')}`,
      `## ${snapshot.status === 'playing' ? emoji.get('online') : emoji.get('idle')} ${escapeMarkdown(snapshot.voiceChannelName ?? 'Voice')}`,
      `${emoji.get('headphones')} ${snapshot.listenerCount} listening · ${emoji.get('queue')} ${snapshot.queue.length} queued · ${emoji.get('volume')} ${snapshot.volume}% ${volumeRail(snapshot.volume)}`,
      `${emoji.get('clock')} Gateway ${metric(bot)} · Lavalink ${metric(latency)}${snapshot.nodeName ? ` · node \`${snapshot.nodeName}\`` : ''}`,
      `${emoji.get('equalizer')} Processing ${snapshot.filters.enabled ? 'active' : 'bypassed'} · DJ mode ${snapshot.djMode ? 'on' : 'off'}`
    ].join('\n')
  );
  return card(SURFACE_ACCENT.player, section, divider(), text(`-# 24/7 mode **${settings.twentyFourSeven ? 'on' : 'off'}** · autoplay default **${settings.autoplayDefault ? 'on' : 'off'}** · karaoke ${snapshot.filters.effects.karaoke ? 'on' : 'off'}`));
}

// ── Help / about ─────────────────────────────────────────────────────────

export function premiumHelp(emoji: EmojiManager, groups: Array<{ title: string; icon: string; commands: string[] }>): ContainerBuilder {
  const body = groups
    .map((group) => `${group.icon} **${group.title}**\n${group.commands.map((command) => `-# \`${command}\``).join('  ')}`)
    .join('\n\n');
  return card(
    SURFACE_ACCENT.player,
    text([`${eyebrow('help')}`, `## ${emoji.get('sparkles')} Everything MELO can do`, '', body].join('\n'))
  );
}

/** About card with the version + real limits, no invented numbers. */
export function premiumAbout(info: { guilds: number; users: number; playlists: number; uptime: string; version: string; nodes: number }, emoji: EmojiManager): ContainerBuilder {
  const tile = (icon: string, value: string, caption: string) => `${icon} **\`${value}\`**\n-# ${caption}`;
  return card(
    SURFACE_ACCENT.player,
    text(
      [
        `${eyebrow('about')}`,
        `## ${emoji.get('disc')} MELO \`v${info.version}\``,
        '-# A Discord-native music engine: Lavalink 4.3, 15-band EQ, lyrics, playlists.',
        '',
        `${tile(emoji.get('radio'), String(info.guilds), 'servers')}\n\n${tile(emoji.get('headphones'), String(info.users), 'listeners')}\n\n${tile(emoji.get('playlist'), String(info.playlists), 'playlists')}`,
        '',
        `-# ${emoji.get('clock')} uptime ${info.uptime} · ${info.nodes} audio node${info.nodes === 1 ? '' : 's'} · processed server-side`
      ].join('\n')
    )
  );
}

// ── Settings ─────────────────────────────────────────────────────────────

/** Settings summary built from the real guild config object. */
export interface SettingsShape {
  djRoleIds: string[];
  defaultVolume: number;
  maxQueueSize: number;
  autoplayDefault: boolean;
  fairQueueEnabled: boolean;
  fairQueueMaxAhead: number;
  announceNowPlaying: boolean;
  twentyFourSeven: boolean;
  restrictToDj: boolean;
  requestChannelId: string | null;
  voteSkipEnabled: boolean;
  voteSkipRatio: number;
}

/** Settings summary built from the real guild config object. */
export function premiumSettings(config: SettingsShape, emoji: EmojiManager): ContainerBuilder {
  const onOff = (value: boolean) => (value ? '✅ on' : '⬜ off');
  const groups: Array<[string, string[]]> = [
    [
      'Playback',
      [
        `Default volume **${config.defaultVolume}%**`,
        `Max queue **${config.maxQueueSize}**`,
        `Autoplay default ${onOff(config.autoplayDefault)}`,
        `Announce now playing ${onOff(config.announceNowPlaying)}`
      ]
    ],
    [
      'Permissions',
      [
        `DJ roles ${config.djRoleIds.length ? config.djRoleIds.map((id) => `<@&${id}>`).join(', ') : '*none*'}`,
        `DJ-only controls ${onOff(config.restrictToDj)}`,
        `Vote skip ${config.voteSkipEnabled ? `**on** (${Math.round(config.voteSkipRatio * 100)}%)` : '**off**'}`
      ]
    ],
    [
      'Fairness & presence',
      [
        `Fair queue ${onOff(config.fairQueueEnabled)}${config.fairQueueEnabled ? ` · max **${config.fairQueueMaxAhead}** ahead` : ''}`,
        `24/7 mode ${onOff(config.twentyFourSeven)}`,
        `Request channel ${config.requestChannelId ? `<#${config.requestChannelId}>` : '*any channel*'}`
      ]
    ]
  ];
  return card(
    SURFACE_ACCENT.neutral,
    text(
      [
        `${eyebrow('server settings')}`,
        `## ${emoji.get('settings')} Music configuration`,
        '',
        ...groups.map(([title, rows]) => `**${title}**\n${rows.map((row) => `-# ${row}`).join('\n')}`)
      ].join('\n')
    )
  );
}

// ── Discovery / mood control rows ────────────────────────────────────────

/** "Play mix / refresh / moods / similar" row for the discovery card. */
export function discoveryControlRow(emoji: EmojiManager): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('discover:mix').setStyle(ButtonStyle.Primary).setEmoji(emoji.componentEmoji('play')).setLabel('Play mix'),
    new ButtonBuilder().setCustomId('discover:refresh').setStyle(ButtonStyle.Secondary).setEmoji({ name: '🔄' }).setLabel('Refresh'),
    new ButtonBuilder().setCustomId('discover:moods').setStyle(ButtonStyle.Secondary).setEmoji({ name: '🌈' }).setLabel('Moods'),
    new ButtonBuilder().setCustomId('discover:similar').setStyle(ButtonStyle.Secondary).setEmoji(emoji.componentEmoji('sparkles')).setLabel('More like this')
  );
}

/** Mood buttons (four per row), each starting a real mood mix. */
export function moodControlRows(): ActionRowBuilder<ButtonBuilder>[] {
  const moods = Object.values(MOODS);
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let index = 0; index < moods.length; index += 4) {
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        ...moods.slice(index, index + 4).map((mood) =>
          new ButtonBuilder()
            .setCustomId(`discover:mood:${mood.key}`)
            .setStyle(ButtonStyle.Secondary)
            .setEmoji({ name: mood.emoji })
            .setLabel(mood.label)
        )
      )
    );
  }
  return rows;
}

// ── Health / ping ────────────────────────────────────────────────────────

/** Playlist health: real metadata issues, no invented availability. */
export function premiumPlaylistHealth(
  playlist: { name: string; trackCount: number; artworkUrl: string | null },
  issues: Array<{ title: string; reason: string }>,
  emoji: EmojiManager
): ContainerBuilder {
  const tone = issues.length ? 0xfbbf24 : 0x34d399;
  const body = issues.length
    ? `${eyebrow('playlist health')}\n## ${emoji.get('error')} ${issues.length} issue${issues.length === 1 ? '' : 's'} found\n-# ${escapeMarkdown(truncate(playlist.name, 60))} · ${playlist.trackCount} tracks\n\n${issues
        .slice(0, 15)
        .map((issue) => `-# • **${escapeMarkdown(truncate(issue.title, 55))}** — ${escapeMarkdown(truncate(issue.reason, 60))}`)
        .join('\n')}\n\n-# Unavailable tracks can be removed with **/playlist remove**.`
    : `${eyebrow('playlist health')}\n## ${emoji.get('success')} All tracks look healthy\n-# ${escapeMarkdown(truncate(playlist.name, 60))} · ${playlist.trackCount} tracks\n\n-# Checked against MELO's local metadata heuristics. Deep availability checks run when the playlist is queued.`;
  return card(tone, text(body));
}

/** Ping card: gateway, database and node latency, honestly measured. */
export function premiumPing(
  info: {
    gatewayMs: number;
    database: { connected: boolean; latencyMs: number | null };
    nodes: Array<{ id: string; connected: boolean; players: number; pingMs: number | null }>;
    version: string;
    djsVersion: string;
  },
  emoji: EmojiManager
): ContainerBuilder {
  const nodes = info.nodes.length
    ? info.nodes
        .map(
          (node) =>
            `-# ${node.connected ? emoji.get('online') : emoji.get('offline')} **${escapeMarkdown(node.id)}** · ${node.players} players · ${node.pingMs === null ? 'unmeasured' : `${node.pingMs} ms`}`
        )
        .join('\n')
    : '-# *No audio nodes configured*';
  return card(
    SURFACE_ACCENT.neutral,
    text(
      [
        `${eyebrow('latency')}`,
        `## ${emoji.get('bolt')} Pong`,
        '',
        `${emoji.get('online')} **Gateway** ${metric(`${Math.max(0, Math.round(info.gatewayMs))} ms`)} · ${emoji.get('disc')} **Database** ${info.database.connected ? metric(`${info.database.latencyMs ?? '?'} ms`) : '**disconnected**'}`,
        '',
        `${eyebrow('audio nodes')}`,
        nodes,
        '',
        `-# MELO ${info.version} · discord.js ${info.djsVersion}`
      ].join('\n')
    )
  );
}

// ── Premium / developer ──────────────────────────────────────────────────

/** Honest premium explainer: what is actually gated, what never will be. */
export function premiumPremiumCard(emoji: EmojiManager): ContainerBuilder {
  return card(
    0xd8b4fe,
    text(
      [
        `${eyebrow('premium')}`,
        `## ${emoji.get('crown')} Premium, without the tricks`,
        '-# Everything core stays free: playback, queue, EQ, lyrics, playlists.',
        '',
        `${emoji.get('sparkles')} **What premium adds**\n-# Longer saved-preset shelves · unlimited playlist covers · early access to new effects · supporter badge`,
        '',
        `${emoji.get('verified')} **What it never does**\n-# No audio-quality gating · no "premium-only" tracks · no paywalled queue slots`,
        '',
        '-# Billing lives in the dashboard when it ships — no purchase can happen from Discord.'
      ].join('\n')
    )
  );
}

/** Operator diagnostics with real numbers (node health, DB latency, memory). */
export function premiumDeveloper(
  info: {
    version: string;
    nodeVersion: string;
    uptime: string;
    memoryMb: number;
    nodes: Array<{ id: string; connected: boolean; players: number; pingMs: number | null }>;
    database: { connected: boolean; latencyMs: number | null };
  },
  emoji: EmojiManager
): ContainerBuilder {
  const nodes = info.nodes.length
    ? info.nodes
        .map(
          (node) =>
            `${node.connected ? emoji.get('online') : emoji.get('offline')} **${escapeMarkdown(node.id)}** · ${node.players} player${node.players === 1 ? '' : 's'} · ${node.pingMs === null ? 'ping unmeasured' : `${node.pingMs} ms`}`
        )
        .join('\n')
    : '-# *No audio nodes configured*';
  return card(
    SURFACE_ACCENT.neutral,
    text(
      [
        `${eyebrow('developer')}`,
        `## ${emoji.get('bolt')} Service health`,
        '',
        `**Build** · v${info.version} · node ${info.nodeVersion} · uptime ${info.uptime}`,
        `**Memory** · \`${info.memoryMb} MB\` RSS`,
        `**Database** · ${info.database.connected ? emoji.get('success') : emoji.get('error')} ${info.database.connected ? `connected · \`${info.database.latencyMs ?? '?'} ms\`` : 'unreachable'}`,
        '',
        `${eyebrow('audio nodes')}`,
        nodes
      ].join('\n')
    )
  );
}

// ── Search select menu row ───────────────────────────────────────────────

/**
 * Pick buttons for search results.
 *
 * The search query travels inside the custom id (Discord allows 100 chars), so
 * a pick re-resolves the *same* query and takes the same ranked slot. No hidden
 * cache, and the queued track is the one Lavalink currently ranks there.
 */
export function searchSelectRow(results: SearchResultRow[], query: string): ActionRowBuilder<ButtonBuilder> | null {
  if (!results.length) return null;
  const encodedQuery = truncate(query.replace(/:/g, ' '), 60);
  const buttons = results.slice(0, 5).map((result, index) =>
    new ButtonBuilder()
      .setCustomId(`search:pick:${index}:${encodedQuery}`)
      .setLabel(`${index + 1}`)
      .setStyle(index === 0 ? ButtonStyle.Primary : ButtonStyle.Secondary)
  );
  return new ActionRowBuilder<ButtonBuilder>().addComponents(...buttons);
}

export { hero, artwork };
