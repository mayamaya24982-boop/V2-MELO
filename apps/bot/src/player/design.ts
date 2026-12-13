import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  SectionBuilder,
  SeparatorBuilder,
  StringSelectMenuBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailBuilder,
  type MessageCreateOptions,
  type MessageEditOptions
} from 'discord.js';
import { BRAND, DISCORD_LIMITS, EmojiManager, escapeMarkdown, formatDuration, truncate, type NormalizedTrack, type PlayerSnapshot } from '@melo/shared';

/**
 * Absolute artwork URL.
 *
 * Discord only renders absolute https URLs for section accessories and media
 * galleries, while `FALLBACK_ARTWORK` is a path served by the dashboard. The
 * public base URL comes from the environment, and falls back to a Discord CDN
 * asset so artwork never renders broken.
 */
const DEFAULT_FALLBACK = 'https://cdn.discordapp.com/embed/avatars/0.png';

export function artworkUrl(url: string | null | undefined): string {
  if (url && /^https?:\/\//i.test(url)) return url;
  const base = (process.env.PUBLIC_URL ?? '').replace(/\/$/, '');
  if (url && base) return url.startsWith('/') ? `${base}${url}` : url;
  if (base) return `${base}/artwork/fallback-cover.png`;
  return DEFAULT_FALLBACK;
}

/**
 * MELO Discord design system (Components V2).
 *
 * The visual language mirrors the MELO reference design: violet glass cards,
 * artwork-first sections, thin accent rails, small-caps labels, monospaced
 * numerals and a single strong CTA per surface.
 *
 * Ported, not copied: Discord has no fonts, blur or gradients of our own, so
 * hierarchy is carried by headings (`###`), subtext (`-#`), inline code for
 * numerals, separators for card edges and the container accent colour for the
 * brand rail. Nothing here is decorative-only — every text line renders live
 * player state and every button is wired to a real handler.
 */

export const V2_FLAGS = 1 << 15; // MessageFlags.IsComponentsV2

/** Accent colours used as the "rail" on each surface. */
export const SURFACE_ACCENT = {
  player: BRAND.embedColor,
  queue: 0x7c3aed,
  studio: 0xa78bfa,
  library: 0x8b5cf6,
  lyrics: 0xd8b4fe,
  discovery: 0x38bdf8,
  stats: 0x34d399,
  neutral: 0x1b1b2a
} as const;

/** Small-caps style label used above values, like the reference's eyebrow text. */
export function eyebrow(label: string): string {
  return `-# ${label.toUpperCase()}`;
}

/** Monospaced numeric pill — the reference uses tabular numerals everywhere. */
export function metric(value: string): string {
  return `\`${value}\``;
}

/** A labelled value row (label left, value right) rendered as one text block. */
export function kv(label: string, value: string): string {
  return `-# ${label} · ${value}`;
}

export function progressRail(positionMs: number, durationMs: number, size = 26): string {
  const width = Math.max(8, Math.min(size, 38));
  if (!durationMs || durationMs <= 0) {
    return `${'━'.repeat(Math.floor(width / 2))}●${'─'.repeat(Math.ceil(width / 2))}`;
  }
  const ratio = Math.min(1, Math.max(0, positionMs / durationMs));
  const knob = Math.min(width - 1, Math.round(ratio * (width - 1)));
  return `${'━'.repeat(knob)}●${'─'.repeat(width - 1 - knob)}`;
}

/** Volume meter (0..200 mapped to 10 cells). */
export function volumeRail(volume: number, cells = 10): string {
  const filled = Math.round(Math.min(200, Math.max(0, volume)) / 200 * cells);
  return `${'▰'.repeat(filled)}${'▱'.repeat(cells - filled)}`;
}

/** Repeat / autoplay / DJ mode chips, only when active (no dead chips). */
export function stateChips(snapshot: PlayerSnapshot, emoji: EmojiManager): string {
  const chips: string[] = [];
  if (snapshot.paused) chips.push('⏸ **PAUSED**');
  if (snapshot.repeat === 'track') chips.push(`${emoji.get('loopOne')} **TRACK**`);
  if (snapshot.repeat === 'queue') chips.push(`${emoji.get('loop')} **QUEUE**`);
  if (snapshot.autoplay) chips.push(`${emoji.get('sparkles')} **AUTOPLAY**`);
  if (snapshot.djMode) chips.push('🎧 **DJ**');
  if (snapshot.current?.info.isStream) chips.push('🔴 **LIVE**');
  if (snapshot.filters.enabled && (snapshot.filters.presetId || snapshot.filters.bands.some((b) => Math.abs(b) > 0.05))) {
    chips.push(`${emoji.get('equalizer')} **EQ**`);
  }
  return chips.length ? chips.join('  ·  ') : '';
}

/**
 * Who asked for this track.
 *
 * `requester` is round-tripped through Lavalink `userData` as plain JSON, so at
 * runtime it can be an object missing `username` even though the type says
 * otherwise — that threw `Cannot read properties of undefined` and killed
 * `/nowplaying`. Treat a missing or blank name as AutoPlay.
 */
export function requesterName(track: NormalizedTrack): string {
  const name = track.requester?.username;
  if (typeof name !== 'string' || name.trim() === '') return 'AutoPlay';
  return escapeMarkdown(name);
}

/** Anything a container can hold. */
export type CardChild = SectionBuilder | TextDisplayBuilder | SeparatorBuilder | MediaGalleryBuilder | ActionRowBuilder<ButtonBuilder>;

/** Standard container: accent rail + padding, like the reference's card shells. */
export function card(accent: number, ...components: CardChild[]): ContainerBuilder {
  const container = new ContainerBuilder().setAccentColor(accent);
  for (const component of components) {
    if (component instanceof SectionBuilder) container.addSectionComponents(component);
    else if (component instanceof TextDisplayBuilder) container.addTextDisplayComponents(component);
    else if (component instanceof SeparatorBuilder) container.addSeparatorComponents(component);
    else if (component instanceof MediaGalleryBuilder) container.addMediaGalleryComponents(component);
    else if (component instanceof ActionRowBuilder) container.addActionRowComponents(component as ActionRowBuilder<never>);
  }
  return container;
}

export function divider(spacing: 'small' | 'large' = 'small'): SeparatorBuilder {
  return new SeparatorBuilder().setDivider(true).setSpacing(spacing === 'large' ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
}

export function spacer(): SeparatorBuilder {
  return new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small);
}

export function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(truncate(content, DISCORD_LIMITS.embedDescription));
}

/** Artwork tile used as a section accessory (Discord renders it ~80px). */
export function artwork(url: string | null | undefined, description: string): ThumbnailBuilder {
  return new ThumbnailBuilder().setURL(artworkUrl(url)).setDescription(truncate(description, 100));
}

/** Full-width hero artwork (large image) used on the player and now-playing. */
export function hero(url: string | null | undefined, description: string): MediaGalleryBuilder {
  const gallery = new MediaGalleryBuilder();
  gallery.addItems(
    new MediaGalleryItemBuilder({
      media: { url: artworkUrl(url) },
      description: truncate(description, 100)
    })
  );
  return gallery;
}

export function button(
  customId: string,
  emoji: EmojiManager,
  key: string,
  options: { label?: string; style?: ButtonStyle; disabled?: boolean } = {}
): ButtonBuilder {
  const builder = new ButtonBuilder()
    .setCustomId(customId)
    .setStyle(options.style ?? ButtonStyle.Secondary)
    .setEmoji(emoji.componentEmoji(key));
  if (options.label) builder.setLabel(options.label);
  if (options.disabled) builder.setDisabled(true);
  return builder;
}

/** Transport row, styled like the reference's control cluster. */
export function transportRow(snapshot: PlayerSnapshot, emoji: EmojiManager, scope = 'player'): ActionRowBuilder<ButtonBuilder> {
  const disabled = !snapshot.current;
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    button(`${scope}:shuffle`, emoji, 'shuffle', { disabled: snapshot.queue.length < 2 }),
    button(`${scope}:previous`, emoji, 'previous', { disabled: snapshot.history.length === 0 }),
    button(`${scope}:pause`, emoji, snapshot.paused ? 'play' : 'pause', { style: snapshot.paused ? ButtonStyle.Success : ButtonStyle.Primary }),
    button(`${scope}:skip`, emoji, 'skip', { disabled }),
    button(`${scope}:stop`, emoji, 'stop', { style: ButtonStyle.Danger, disabled })
  );
}

/**
 * A Components V2 message payload.
 *
 * Typed structurally (not via discord.js' option unions) because the V2 flag
 * is not part of the classic interaction-reply flag set, so a plain
 * `MessageCreateOptions` would reject it.
 */
export interface V2Payload {
  components: unknown[];
  flags: number;
  allowedMentions?: unknown;
}

type AnyActionRow = ActionRowBuilder<ButtonBuilder> | ActionRowBuilder<StringSelectMenuBuilder>;

/** Convert V2 components + rows into a send/edit payload with the V2 flag set. */
export function v2Payload(
  components: Array<ContainerBuilder | AnyActionRow | CardChild>,
  options: { ephemeral?: boolean; allowedMentions?: MessageCreateOptions['allowedMentions'] } = {}
): V2Payload {
  let flags = V2_FLAGS;
  if (options.ephemeral) flags |= 64;
  return {
    components: components.map((component) => ('toJSON' in component ? (component as { toJSON: () => unknown }).toJSON() : component)),
    flags,
    ...(options.allowedMentions ? { allowedMentions: options.allowedMentions } : {})
  };
}

/** Short "now playing" strip reused by queue/lyrics/studio surfaces. */
export function nowPlayingStrip(snapshot: PlayerSnapshot, emoji: EmojiManager): TextDisplayBuilder {
  if (!snapshot.current) {
    return text(`${emoji.get('headphones')} **Nothing playing** — start with **/play**`);
  }
  const percent = snapshot.durationMs ? Math.round((snapshot.positionMs / snapshot.durationMs) * 100) : 0;
  return text(
    [
      `${eyebrow('now playing')}`,
      `**${escapeMarkdown(truncate(snapshot.current.info.title, 90))}**`,
      `-# ${escapeMarkdown(truncate(snapshot.current.info.author, 60))} · ${metric(formatDuration(snapshot.positionMs))} / ${metric(
        snapshot.current.info.isStream ? 'LIVE' : formatDuration(snapshot.durationMs)
      )} · ${percent}% · ${emoji.get('crown')} ${requesterName(snapshot.current)}`
    ].join('\n')
  );
}

export function formatTimecode(positionMs: number, durationMs: number): string {
  return `${formatDuration(positionMs)} / ${durationMs ? formatDuration(durationMs) : 'LIVE'}`;
}
