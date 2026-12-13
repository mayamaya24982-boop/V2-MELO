import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  SectionBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextDisplayBuilder
} from 'discord.js';
import {
  DISCORD_LIMITS,
  EmojiManager,
  escapeMarkdown,
  FILTER_PRESETS,
  formatDuration,
  formatDurationShort,
  MOODS,
  truncate,
  type FilterConfig,
  type PlayerSnapshot,
  type PlaylistRecord,
  type PlaylistTrackRecord
} from '@melo/shared';
import {
  artwork,
  button,
  card,
  divider,
  eyebrow,
  hero,
  metric,
  nowPlayingStrip,
  requesterName,
  spacer,
  SURFACE_ACCENT,
  text,
  transportRow,
  volumeRail,
  progressRail,
  stateChips
} from './design.js';

/**
 * Premium Discord surfaces (Components V2).
 *
 * These replace the legacy embed renderers on the *interactive* surfaces while
 * keeping the same handler contract: every custom id here exists in
 * `panel-handlers.ts`. Layouts follow the MELO reference — artwork card on the
 * left, mono timecodes, accent rail, one accent CTA per surface.
 */

const cap = (value: string, max: number): string => truncate(value, max);

// ── Music card ───────────────────────────────────────────────────────────

export interface MusicCardOptions {
  /** show the artwork as a large hero image instead of a thumbnail */
  hero?: boolean;
  /** custom footer line (e.g. "added 2m ago") */
  footnote?: string;
  /** index label like "01" */
  index?: number;
}

/**
 * A single track rendered as a premium card.
 * This is the atom the queue, playlist and discovery surfaces are built from.
 */
export function musicCard(track: {
  title: string;
  author: string;
  durationMs: number;
  artworkUrl?: string | null;
  album?: string | null;
  requester?: string | null;
  source?: string | null;
  isStream?: boolean;
}, emoji: EmojiManager, options: MusicCardOptions = {}): ContainerBuilder {
  const title = cap(track.title, 120);
  const index = options.index !== undefined ? `${String(options.index).padStart(2, '0')} · ` : '';
  const body = [
    `${eyebrow(options.hero ? 'now playing' : 'track')}`,
    `### ${index}${escapeMarkdown(title)}`,
    `${emoji.get('artist')} ${escapeMarkdown(cap(track.author, 70))}${track.album ? ` · *${escapeMarkdown(cap(track.album, 50))}*` : ''}`,
    '',
    `${metric(track.isStream ? 'LIVE' : formatDuration(track.durationMs))}${track.requester ? ` · ${emoji.get('crown')} **${escapeMarkdown(cap(track.requester, 40))}**` : ''}${track.source ? ` · \`${track.source}\`` : ''}`,
    ...(options.footnote ? ['', `-# ${options.footnote}`] : [])
  ].join('\n');

  if (options.hero) {
    return card(
      SURFACE_ACCENT.player,
      hero(track.artworkUrl, `${track.title} by ${track.author}`),
      spacer(),
      text(body)
    );
  }
  const section = new SectionBuilder()
    .addTextDisplayComponents(text(body))
    .setThumbnailAccessory(artwork(track.artworkUrl, `${track.title} cover`));
  return card(SURFACE_ACCENT.library, section);
}

// ── Player ───────────────────────────────────────────────────────────────

/**
 * The main player panel.
 * Artwork hero + title + mono timecode + rail + transport, mirroring the
 * reference's "Now Playing" card.
 */
export function premiumPlayer(snapshot: PlayerSnapshot, emoji: EmojiManager): ContainerBuilder[] {
  const track = snapshot.current;
  const chipLine = stateChips(snapshot, emoji);

  if (!track) {
    return [
      card(
        SURFACE_ACCENT.neutral,
        text(
          [
            `## ${emoji.get('headphones')} Nothing is playing`,
            '-# Queue something to light this panel up.',
            '',
            `Use **/play** with a title, an artist, a URL, or an audio attachment.`,
            `${emoji.get('sparkles')} *Try \`/play lo-fi beats\`, \`/play <youtube link>\` or \`/play\` + a file.*`
          ].join('\n')
        )
      )
    ];
  }

  const percent = snapshot.durationMs ? Math.round((snapshot.positionMs / snapshot.durationMs) * 100) : 0;
  const titleBlock = new SectionBuilder()
    .addTextDisplayComponents(
      text(
        [
          `${eyebrow(snapshot.paused ? 'paused' : 'now playing')}`,
          `### ${emoji.get('verified')} ${escapeMarkdown(cap(track.info.title, 90))}`,
          `${emoji.get('artist')} **${escapeMarkdown(cap(track.info.author, 60))}**`
        ].join('\n')
      )
    )
    .setThumbnailAccessory(artwork(track.info.artworkUrl, `${track.info.title} cover`));

  const metaBlock = text(
    [
      track.info.albumName ? `${emoji.get('album')} ${escapeMarkdown(cap(track.info.albumName, 60))}` : `${emoji.get('album')} *Single / unknown album*`,
      `${emoji.get('crown')} Requested by **${requesterName(track)}**`,
      `${emoji.get('radio')} ${track.info.sourceName ?? 'unknown source'}${snapshot.nodeName ? ` · node \`${snapshot.nodeName}\`` : ''}`
    ].join('\n')
  );

  // Discord body text is proportional, so the rail lives inside a code span and
  // the timecodes sit on their own line as tabular numerals.
  const timeBlock = text(
    [
      `\`${progressRail(snapshot.positionMs, snapshot.durationMs)}\` **${percent}%**`,
      `${metric(formatDuration(snapshot.positionMs))} elapsed · ${metric(track.info.isStream ? 'LIVE' : formatDuration(track.info.durationMs))} total`
    ].join('\n')
  );

  const footer = text(
    [
      `${eyebrow('session')}`,
      `${emoji.get('microphone')} ${escapeMarkdown(snapshot.voiceChannelName ?? 'voice')} · ${emoji.get('headphones')} ${snapshot.listenerCount} listening · ${emoji.get('queue')} ${snapshot.queue.length} queued`,
      `${emoji.get('volume')} ${metric(`${snapshot.volume}%`)} ${volumeRail(snapshot.volume)}${snapshot.durationMs > snapshot.positionMs ? ` · ${emoji.get('clock')} ${formatDurationShort(snapshot.durationMs - snapshot.positionMs)} left` : ''}`,
      chipLine || '-# clean signal · no filters · loop off'
    ].join('\n')
  );

  const container = card(
    SURFACE_ACCENT.player,
    titleBlock,
    divider(),
    metaBlock,
    spacer(),
    timeBlock,
    divider(),
    footer
  );

  // Primary transport first — this is the control a listener reaches for.
  const transport = new ActionRowBuilder<ButtonBuilder>().addComponents(
    button('player:shuffle', emoji, 'shuffle', { disabled: snapshot.queue.length < 2 }),
    button('player:previous', emoji, 'previous', { disabled: snapshot.history.length === 0 }),
    button('player:pause', emoji, snapshot.paused ? 'play' : 'pause', { style: snapshot.paused ? ButtonStyle.Success : ButtonStyle.Primary }),
    button('player:skip', emoji, 'skip'),
    button('player:stop', emoji, 'stop', { style: ButtonStyle.Danger })
  );

  const secondRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    button('player:loop', emoji, snapshot.repeat === 'track' ? 'loopOne' : 'loop', {
      style: snapshot.repeat === 'off' ? ButtonStyle.Secondary : ButtonStyle.Primary
    }),
    button('player:volume-down', emoji, 'volume', { label: '−10' }),
    button('player:volume-up', emoji, 'volume', { label: '+10' }),
    button('player:autoplay', emoji, 'sparkles', { style: snapshot.autoplay ? ButtonStyle.Primary : ButtonStyle.Secondary }),
    button('player:open-eq', emoji, 'equalizer', { label: 'Studio' })
  );
  const thirdRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    button('player:lyrics', emoji, 'lyrics', { label: 'Lyrics' }),
    button('player:queue', emoji, 'queue', { label: 'Queue' }),
    button('player:bookmark', emoji, 'heart', { label: 'Save' }),
    button('player:share', emoji, 'share', { label: 'Share' })
  );

  return [container, transport as never, secondRow as never, thirdRow as never];
}

// ── Queue ────────────────────────────────────────────────────────────────

export interface QueueViewOptions {
  page: number;
  pageSize: number;
}

/** Queue list with numbered mono indices, durations and a select menu. */
export function premiumQueue(
  snapshot: PlayerSnapshot,
  emoji: EmojiManager,
  options: QueueViewOptions
): { containers: ContainerBuilder[]; rows: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] } {
  const { page, pageSize } = options;
  const totalPages = Math.max(1, Math.ceil(snapshot.queue.length / pageSize));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const slice = snapshot.queue.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const totalMs = snapshot.queue.reduce((sum, t) => sum + (t.info.durationMs || 0), 0);

  const header = text(
    [
      `## ${emoji.get('queue')} Queue`,
      `-# ${snapshot.queue.length} track${snapshot.queue.length === 1 ? '' : 's'} · ${formatDurationShort(totalMs)} total · page ${safePage + 1}/${totalPages}`
    ].join('\n')
  );

  const rows: string[] = [];
  slice.forEach((track, i) => {
    const position = safePage * pageSize + i + 1;
    rows.push(
      `**${String(position).padStart(2, '0')}**  ${escapeMarkdown(cap(track.info.title, 52))}\n-# ${escapeMarkdown(cap(track.info.author, 34))} · ${metric(
        track.info.isStream ? 'LIVE' : formatDuration(track.info.durationMs)
      )} · ${emoji.get('crown')} ${requesterName(track)}`
    );
  });

  const list = slice.length ? rows.join('\n') : `-# ${emoji.get('sparkles')} The queue is empty. Add something with **/play**.`;

  const container = card(
    SURFACE_ACCENT.queue,
    header,
    divider(),
    nowPlayingStrip(snapshot, emoji),
    divider(),
    text(list),
    spacer(),
    text(
      `-# Loop **${snapshot.repeat}** · Autoplay **${snapshot.autoplay ? 'on' : 'off'}** · DJ mode **${snapshot.djMode ? 'on' : 'off'}** · Volume ${snapshot.volume}% ${volumeRail(snapshot.volume)}`
    )
  );

  const controls: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];
  if (slice.length) {
    controls.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`queue:select:${safePage}`)
          .setPlaceholder('Inspect or manage a track')
          .addOptions(
            slice.slice(0, DISCORD_LIMITS.selectOptions).map((track, idx) => {
              const option = new StringSelectMenuOptionBuilder()
                .setLabel(cap(`${safePage * pageSize + idx + 1}. ${track.info.title}`, 100))
                .setDescription(cap(`${track.info.author} · ${formatDuration(track.info.durationMs)}`, 100))
                .setValue(String(safePage * pageSize + idx));
              const art = track.info.artworkUrl;
              if (art && /^https?:/i.test(art)) {
                option.setEmoji({ name: '🎵' });
              }
              return option;
            })
          )
      )
    );
  }
  controls.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button(`queue:page:${safePage - 1}`, emoji, 'previous', { disabled: safePage <= 0 }),
      button(`queue:page:${safePage + 1}`, emoji, 'skip', { disabled: safePage >= totalPages - 1 }),
      button('queue:shuffle', emoji, 'shuffle', { style: ButtonStyle.Primary }),
      button('queue:autoplay', emoji, 'sparkles', { style: snapshot.autoplay ? ButtonStyle.Primary : ButtonStyle.Secondary }),
      button('queue:clear', emoji, 'trash', { style: ButtonStyle.Danger, disabled: snapshot.queue.length === 0 })
    )
  );
  controls.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button('queue:refresh', emoji, 'loading', { label: 'Refresh' }),
      button('player:pause', emoji, snapshot.paused ? 'play' : 'pause'),
      button('player:skip', emoji, 'skip'),
      button('player:loop', emoji, 'loop', { label: `Loop: ${snapshot.repeat}` })
    )
  );

  return { containers: [container], rows: controls };
}

// ── Audio Studio ─────────────────────────────────────────────────────────

/**
 * Studio home: effect tiles (real toggles), the current signal chain and a
 * live "what the channel hears" summary. The reference's studio card, ported.
 */
export function premiumStudio(snapshot: PlayerSnapshot, emoji: EmojiManager): { containers: ContainerBuilder[]; rows: ActionRowBuilder<ButtonBuilder>[] } {
  const fx = snapshot.filters.effects;
  const active: string[] = [];
  if (fx.nightcore || (fx.timescale && fx.timescale.speed > 1.05)) active.push(`${emoji.get('bolt')} **Timescale** ${(fx.timescale?.speed ?? 1.25).toFixed(2)}× speed / ${(fx.timescale?.pitch ?? 1.3).toFixed(2)}× pitch`);
  if (fx.vaporwave) active.push(`${emoji.get('radio')} **Vaporwave** 0.80× / 0.80×`);
  if (fx.karaoke) active.push(`${emoji.get('microphone')} **Karaoke** vocal cancel`);
  if (fx.tremolo) active.push(`${emoji.get('wave')} **Tremolo** ${fx.tremolo.frequency} Hz · depth ${fx.tremolo.depth.toFixed(2)}`);
  if (fx.vibrato) active.push(`${emoji.get('wave')} **Vibrato** ${fx.vibrato.frequency} Hz · depth ${fx.vibrato.depth.toFixed(2)}`);
  if (fx.rotation) active.push(`${emoji.get('headphones')} **8D rotation** ${fx.rotation.rotationHz} Hz`);
  if (fx.lowPass) active.push(`${emoji.get('radio')} **Low-pass** smoothing ${fx.lowPass.smoothing}`);
  if (fx.distortion) active.push(`${emoji.get('bolt')} **Distortion** drive ${(fx.distortion.sinScale ?? 0).toFixed(2)}`);
  if (fx.bassBoost > 0) active.push(`${emoji.get('wave')} **Bass boost** ${Math.round(fx.bassBoost * 100)}%`);
  if (fx.trebleBoost > 0) active.push(`${emoji.get('wave')} **Treble boost** ${Math.round(fx.trebleBoost * 100)}%`);

  const presetName = FILTER_PRESETS.find((preset) => preset.id === snapshot.filters.presetId)?.name ?? 'Custom';
  const peak = Math.max(...snapshot.filters.bands.map((b) => Math.abs(b)));
  const rack = active.length ? active.join('\n') : '-# *Clean signal — no effects engaged*';

  const body = text(
    [
      `## ${emoji.get('sparkles')} Audio Studio`,
      `${eyebrow('signal chain')}`,
      `${emoji.get('equalizer')} **Equalizer** ${snapshot.filters.enabled ? 'active' : 'bypassed'} · preset **${presetName}** · peak ${metric(`${peak > 0 ? '+' : ''}${peak.toFixed(1)} dB`)}`,
      `${emoji.get('bolt')} **Anti-clip preamp** ${metric(`${snapshot.filters.preamp.toFixed(2)}×`)}`,
      '',
      `${eyebrow('effects rack')}`,
      rack,
      '',
      `-# ${active.length} active · applied to the **shared voice stream** (everyone hears it)`
    ].join('\n')
  );

  const container = card(SURFACE_ACCENT.studio, body, divider(), nowPlayingStrip(snapshot, emoji));

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    button('studio:bass', emoji, 'wave', { label: 'Bass', style: fx.bassBoost > 0 ? ButtonStyle.Primary : ButtonStyle.Secondary }),
    button('studio:treble', emoji, 'wave', { label: 'Treble', style: fx.trebleBoost > 0 ? ButtonStyle.Primary : ButtonStyle.Secondary }),
    button('studio:nightcore', emoji, 'bolt', { style: fx.nightcore ? ButtonStyle.Primary : ButtonStyle.Secondary }),
    button('studio:vaporwave', emoji, 'radio', { style: fx.vaporwave ? ButtonStyle.Primary : ButtonStyle.Secondary }),
    button('studio:karaoke', emoji, 'microphone', { style: fx.karaoke ? ButtonStyle.Primary : ButtonStyle.Secondary })
  );
  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    button('studio:8d', emoji, 'headphones', { label: '8D', style: fx.rotation ? ButtonStyle.Primary : ButtonStyle.Secondary }),
    button('studio:tremolo', emoji, 'wave', { style: fx.tremolo ? ButtonStyle.Primary : ButtonStyle.Secondary }),
    button('studio:vibrato', emoji, 'wave', { style: fx.vibrato ? ButtonStyle.Primary : ButtonStyle.Secondary }),
    button('studio:lofi', emoji, 'radio', { label: 'Lo-Fi', style: fx.lowPass ? ButtonStyle.Primary : ButtonStyle.Secondary }),
    button('eq:open', emoji, 'equalizer', { label: 'Equalizer', style: ButtonStyle.Primary })
  );
  const row3 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    button('studio:reset', emoji, 'trash', { label: 'Reset all', style: ButtonStyle.Danger }),
    button('studio:presets', emoji, 'playlist', { label: 'Presets' }),
    button('studio:save', emoji, 'download', { label: 'Save preset' }),
    button('player:pause', emoji, snapshot.paused ? 'play' : 'pause'),
    button('player:skip', emoji, 'skip')
  );

  return { containers: [container], rows: [row1, row2, row3] };
}

/**
 * The 15-band equalizer rendered as a vertical meter rack — the reference's
 * centre piece. Each column's height *is* the stored dB gain, and the buttons
 * below apply real filter presets through the engine.
 */
export function premiumEqualizer(
  snapshot: PlayerSnapshot,
  emoji: EmojiManager
): { containers: ContainerBuilder[]; rows: ActionRowBuilder<ButtonBuilder>[] } {
  const bands = snapshot.filters.bands;
  const labels = ['25', '40', '63', '100', '160', '250', '400', '630', '1K', '1.6K', '2.5K', '4K', '6.3K', '10K', '16K'];
  const activePreset = FILTER_PRESETS.find((preset) => preset.id === snapshot.filters.presetId);

  // Bipolar meter: +12 dB at the top, 0 dB in the middle, -12 dB at the bottom.
  // Positive gains fill upward from the centre line and negative gains fill
  // downward, so the shape of the curve reads at a glance.
  const rows = 8;
  const centreRow = 3.5;
  const lines: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    const level = 12 - (row * 24) / (rows - 1);
    const cells = bands
      .map((gain) => {
        const magnitude = Math.abs(gain);
        if (magnitude < 0.3) return '·';
        if (gain > 0) return row <= centreRow && magnitude >= Math.max(0, level) ? '█' : '·';
        return row > centreRow && magnitude >= Math.abs(Math.min(0, level)) ? '▒' : '·';
      })
      .join(' ');
    const axis = level === 0 ? ' 0dB' : `${level > 0 ? '+' : ''}${level.toFixed(0)}dB`.padStart(4);
    lines.push(`\`${axis}\` ${cells}`);
  }
  lines.push(`\` Fx \` ${labels.map((label) => label.padStart(label.length > 1 ? label.length : 2)).join(' ')}`);
  lines.push(
    `\`dB \` ${bands
      .map((gain) => `${gain > 0 ? '+' : ''}${Math.round(gain)}`.padStart(2))
      .join(' ')}`
  );

  const body = text(
    [
      `## ${emoji.get('equalizer')} Equalizer`,
      `-# preset **${activePreset?.name ?? 'Custom'}** · ${snapshot.filters.enabled ? 'enabled' : 'bypassed'} · preamp ${metric(`${snapshot.filters.preamp.toFixed(2)}×`)}`,
      '',
      lines.join('\n'),
      '',
      bandSummary(bands)
    ].join('\n')
  );

  const container = card(SURFACE_ACCENT.studio, body, divider(), nowPlayingStrip(snapshot, emoji));

  const presets = FILTER_PRESETS.filter((preset) => preset.category === 'equalizer' || preset.category === 'signature');
  const presetButtons = presets.slice(0, 5).map((preset) =>
    button(`eq:preset:${preset.id}`, emoji, 'equalizer', {
      label: truncate(preset.name, 18),
      style: snapshot.filters.presetId === preset.id ? ButtonStyle.Primary : ButtonStyle.Secondary
    })
  );
  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(...presetButtons);
  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    button('eq:bypass', emoji, snapshot.filters.enabled ? 'stop' : 'play', {
      label: snapshot.filters.enabled ? 'Bypass' : 'Enable',
      style: snapshot.filters.enabled ? ButtonStyle.Secondary : ButtonStyle.Success
    }),
    button('eq:reset', emoji, 'trash', { label: 'Flat', style: ButtonStyle.Danger }),
    button('eq:save', emoji, 'download', { label: 'Save preset', style: ButtonStyle.Primary }),
    button('eq:custom', emoji, 'edit', { label: 'Edit band' }),
    button('studio:open', emoji, 'sparkles', { label: 'Effects' })
  );
  const row3 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    button('player:pause', emoji, snapshot.paused ? 'play' : 'pause'),
    button('player:skip', emoji, 'skip'),
    button('player:queue', emoji, 'queue', { label: 'Queue' }),
    button('player:refresh', emoji, 'loading', { label: 'Refresh' })
  );

  return { containers: [container], rows: [row1, row2, row3] };
}

function bandSummary(bands: number[]): string {
  const labels = ['25 Hz', '40 Hz', '63 Hz', '100 Hz', '160 Hz', '250 Hz', '400 Hz', '630 Hz', '1 kHz', '1.6 kHz', '2.5 kHz', '4 kHz', '6.3 kHz', '10 kHz', '16 kHz'];
  const boosted = bands.filter((b) => b > 0.05).length;
  const cut = bands.filter((b) => b < -0.05).length;
  const flat = bands.length - boosted - cut;
  const peakIndex = bands.reduce((best, gain, index) => (Math.abs(gain) > Math.abs(bands[best] ?? 0) ? index : best), 0);
  return `-# ${boosted} boosted · ${cut} cut · ${flat} flat · strongest band ${labels[peakIndex] ?? '—'} (${(bands[peakIndex] ?? 0).toFixed(1)} dB)`;
}

// ── Playlists ────────────────────────────────────────────────────────────

/** Playlist gallery: artwork cards with cover, count and duration. */
export function premiumPlaylists(playlists: PlaylistRecord[], ownerName: string, emoji: EmojiManager, page = 0, pageSize = 4): ContainerBuilder[] {
  const totalPages = Math.max(1, Math.ceil(playlists.length / pageSize));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const slice = playlists.slice(safePage * pageSize, safePage * pageSize + pageSize);

  const header = text(
    [
      `## ${emoji.get('playlist')} Your playlists`,
      `-# ${escapeMarkdown(ownerName)} · ${playlists.length} playlist${playlists.length === 1 ? '' : 's'} · page ${safePage + 1}/${totalPages}`,
      '-# *Private by default — only you can see this list.*'
    ].join('\n')
  );

  const cards = slice.map((playlist) => {
    const section = new SectionBuilder()
      .addTextDisplayComponents(
        text(
          [
            `**${escapeMarkdown(truncate(playlist.name, 60))}** ${playlist.isPublic ? '· 🌐 **public**' : '· 🔒 **private**'}`,
            `-# ${playlist.trackCount} tracks · ${formatDurationShort(playlist.totalDurationMs)} · ${escapeMarkdown(playlist.name)} · updated <t:${Math.floor(playlist.updatedAt / 1000)}:R>`,
            playlist.description ? `-# *${escapeMarkdown(truncate(playlist.description, 80))}*` : ''
          ]
            .filter(Boolean)
            .join('\n')
        )
      )
      .setButtonAccessory(
        new ButtonBuilder().setCustomId(`playlist:open:${playlist.id}`).setStyle(ButtonStyle.Primary).setLabel('Open')
      );
    return section;
  });

  const body: unknown[] = [header, divider(), ...cards];
  if (!slice.length) {
    body.length = 0;
    body.push(
      text(
        [
          `## ${emoji.get('playlist')} No playlists yet`,
          '',
          '**/playlist create** starts one — name it, then add tracks from search or your history.',
          '-# Playlists hold up to 1,000 tracks and stay private until you publish them.'
        ].join('\n')
      )
    );
  }
  return [card(SURFACE_ACCENT.library, ...(body as never[]))];
}

/** Playlist detail: cover hero, meta row and the track list. */
export function premiumPlaylistDetail(
  detail: {
    name: string;
    description: string | null;
    tracks: PlaylistTrackRecord[];
    trackCount: number;
    totalDurationMs: number;
    isPublic: boolean;
    isCollaborative: boolean;
    artworkUrl: string | null;
  },
  emoji: EmojiManager,
  page = 0,
  pageSize = 8
): ContainerBuilder[] {
  const totalPages = Math.max(1, Math.ceil(detail.tracks.length / pageSize));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const slice = detail.tracks.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const cover = detail.artworkUrl ?? slice[0]?.coverUrl ?? null;

  const head = new SectionBuilder()
    .addTextDisplayComponents(
      text(
        [
          `${eyebrow(detail.isPublic ? 'public playlist' : 'private playlist')}`,
          `## ${escapeMarkdown(truncate(detail.name, 80))}`,
          detail.description ? `${escapeMarkdown(truncate(detail.description, 120))}` : '-# *No description yet*',
          `${emoji.get('disc')} ${detail.trackCount} tracks · ${formatDurationShort(detail.totalDurationMs)} · page ${safePage + 1}/${totalPages}`
        ].join('\n')
      )
    )
    .setThumbnailAccessory(artwork(cover, `${detail.name} cover`));

  const rows = slice.map((track, i) => {
    const position = safePage * pageSize + i + 1;
    return `**${String(position).padStart(2, '0')}** ${escapeMarkdown(truncate(track.title, 52))}\n-# ${escapeMarkdown(truncate(track.author, 34))} · ${metric(
      formatDuration(track.durationMs)
    )}`;
  });

  return [
    card(
      SURFACE_ACCENT.library,
      head,
      divider(),
      text(rows.length ? rows.join('\n') : '-# *This playlist is empty*'),
      detail.isCollaborative ? text('-# 👥 Collaborative — collaborators can add and reorder tracks') : spacer()
    )
  ];
}

// ── Discovery / moods ────────────────────────────────────────────────────

/** Mood tile grid — the reference's mood cards as select options + text grid. */
export function premiumDiscovery(
  recommendations: Array<{ title: string; author: string; reason: string }>,
  basis: string,
  emoji: EmojiManager,
  mood?: string
): ContainerBuilder[] {
  const moodDefinition = mood && mood in MOODS ? MOODS[mood as keyof typeof MOODS] : null;
  const header = text(
    [
      `## ${emoji.get('sparkles')} Discovery`,
      moodDefinition ? `-# ${moodDefinition.emoji} **${moodDefinition.label}** · ${moodDefinition.blurb}` : `-# Based on ${escapeMarkdown(basis)}`,
      '-# *Every recommendation explains why it was chosen.*'
    ].join('\n')
  );

  const list = recommendations.length
    ? recommendations
        .slice(0, 8)
        .map(
          (rec, index) =>
            `**${String(index + 1).padStart(2, '0')}** ${escapeMarkdown(truncate(rec.title, 52))}\n-# ${escapeMarkdown(truncate(rec.author, 34))} · ${escapeMarkdown(truncate(rec.reason, 90))}`
        )
        .join('\n')
    : '-# *No recommendations yet — listen to a few tracks so MELO has real signal.*';

  return [card(SURFACE_ACCENT.discovery, header, divider(), text(list))];
}

export function premiumMoods(emoji: EmojiManager): ContainerBuilder[] {
  const grid = Object.values(MOODS)
    .map((mood) => `${mood.emoji} **${mood.label}**\n-# ${mood.blurb}`)
    .join('\n');
  return [
    card(
      SURFACE_ACCENT.discovery,
      text([`## ${emoji.get('headphones')} Mood mixes`, '-# Pick a mood — MELO builds a playable mix from live sources.', '', grid].join('\n'))
    )
  ];
}

// ── Lyrics ───────────────────────────────────────────────────────────────

export function premiumLyrics(
  snapshot: PlayerSnapshot,
  view: { title: string; artist: string; lines: Array<{ timeMs: number; text: string }>; synced: boolean; provider: string; activeIndex: number },
  emoji: EmojiManager
): ContainerBuilder[] {
  if (!view.lines.length) {
    return [
      card(
        SURFACE_ACCENT.lyrics,
        text(
          [
            `## ${emoji.get('lyrics')} ${escapeMarkdown(truncate(view.title, 80))}`,
            `-# ${escapeMarkdown(view.artist)}`,
            '',
            '*No lyrics found for this track.*',
            '-# Try **/lyrics search** with the song title and artist.'
          ].join('\n')
        )
      )
    ];
  }

  const windowSize = 14;
  const center = view.synced ? Math.max(0, view.activeIndex) : 0;
  const start = Math.max(0, Math.min(view.lines.length - windowSize, center - Math.floor(windowSize / 2)));
  const block = view.lines.slice(start, start + windowSize);
  const lines = block.map((line, idx) => {
    const absolute = start + idx;
    if (view.synced && absolute === view.activeIndex) return `## ▸ ${escapeMarkdown(line.text)}`;
    if (view.synced && absolute < view.activeIndex) return `-# ${escapeMarkdown(truncate(line.text, 90))}`;
    return `${escapeMarkdown(truncate(line.text, 90))}`;
  });

  const head = new SectionBuilder()
    .addTextDisplayComponents(
      text(
        [
          `## ${emoji.get('lyrics')} ${escapeMarkdown(truncate(view.title, 70))}`,
          `${emoji.get('artist')} ${escapeMarkdown(view.artist)}`,
          `-# ${view.synced ? 'Synchronized' : 'Plain text'} · via ${view.provider}`
        ].join('\n')
      )
    )
    .setThumbnailAccessory(artwork(snapshot.current?.info.artworkUrl, `${view.title} cover`));

  const rail = view.synced
    ? text(`${progressRail(snapshot.positionMs, snapshot.durationMs, 30)}\n${metric(formatDuration(snapshot.positionMs))} · ${metric(formatDuration(snapshot.durationMs))}`)
    : spacer();

  return [card(SURFACE_ACCENT.lyrics, head, divider(), text(lines.join('\n')), divider(), rail)];
}

// ── Compact confirmations ────────────────────────────────────────────────

/** A single-line success card — used after actions instead of thin text replies. */
export function noticeCard(message: string, emoji: EmojiManager, tone: 'success' | 'error' | 'info' = 'success'): ContainerBuilder {
  const icon = tone === 'success' ? emoji.get('success') : tone === 'error' ? emoji.get('error') : emoji.get('sparkles');
  const accent = tone === 'success' ? 0x34d399 : tone === 'error' ? 0xf87171 : SURFACE_ACCENT.studio;
  return card(accent, text(`${icon} ${message}`));
}

// ── Studio presets ───────────────────────────────────────────────────────

export function premiumPresetRack(snapshot: PlayerSnapshot, emoji: EmojiManager): ContainerBuilder[] {
  const rows = FILTER_PRESETS.map((preset) => {
    const active = snapshot.filters.presetId === preset.id;
    return `${active ? '▸ ' : ''}**${preset.name}** ${active ? '· `active`' : ''}\n-# ${preset.description}`;
  });
  return [
    card(
      SURFACE_ACCENT.studio,
      text([`## ${emoji.get('playlist')} Presets`, `-# ${FILTER_PRESETS.length} tuned curves · applied instantly to the stream`, '', rows.join('\n')].join('\n'))
    )
  ];
}

/** Re-exported so handlers can render a filter summary without the embed path. */
export function describeFilters(config: FilterConfig): string {
  const preset = config.presetId ? FILTER_PRESETS.find((p) => p.id === config.presetId)?.name : null;
  const active = [
    config.effects.bassBoost > 0 ? `bass ${Math.round(config.effects.bassBoost * 100)}%` : '',
    config.effects.trebleBoost > 0 ? `treble ${Math.round(config.effects.trebleBoost * 100)}%` : '',
    config.effects.karaoke ? 'karaoke' : '',
    config.effects.nightcore ? 'nightcore' : '',
    config.effects.vaporwave ? 'vaporwave' : '',
    config.effects.rotation ? '8D' : ''
  ].filter(Boolean);
  return `${preset ?? 'custom'}${active.length ? ` · ${active.join(', ')}` : ''}`;
}
