/**
 * MELO centralised emoji registry.
 *
 * - Custom Discord emoji IDs come from configuration (never hardcoded).
 * - Any missing / unavailable custom emoji falls back to Unicode.
 * - Every string produced here is safe to put in embeds and components.
 */

export const EMOJI_KEYS = [
  'play', 'pause', 'stop', 'skip', 'previous', 'queue', 'volume', 'loop', 'loopOne', 'shuffle',
  'loading', 'success', 'error', 'online', 'offline', 'idle',
  'album', 'artist', 'playlist', 'lyrics', 'equalizer', 'microphone', 'headphones',
  'crown', 'premium', 'verified', 'featured',
  'heart', 'history', 'stats', 'settings', 'support', 'sparkles', 'disc', 'radio', 'clock',
  'plus', 'trash', 'edit', 'download', 'upload', 'share', 'search', 'wave', 'star', 'fire', 'bolt'
] as const;

export type EmojiKey = (typeof EMOJI_KEYS)[number];

/**
 * Every value here must be a real emoji whose FIRST codepoint is in a block
 * Discord accepts for message components. Otherwise the API rejects the whole
 * message with `400 Invalid Form Body` and
 * `components[N].components[M].emoji.name[COMPONENT_INVALID_EMOJI]`, and the
 * command appears to do nothing.
 *
 * These values were replaced because Discord rejects them as component emoji
 * (they are typographic symbols, not emoji, or are missing the required VS16):
 *   queue    ☰  U+2630  -> ☰ was a plain symbol            now 🎵
 *   pause    ⏸️ U+23F8  -> needs VS16, unreliable          now ⏯️-style ⏸ kept off buttons
 *   stop     ⏹️ U+23F9                                     now ⏹ replaced by 🔇/🛑
 *   skip     ⏭️ U+23ED                                     now ⏩
 *   previous ⏮️ U+23EE                                     now ⏪
 *   settings ⚙️ U+2699                                     now 🛠️
 *   clock    ⏱️ U+23F1                                     now 🕘
 *   edit     ✏️ U+270F                                     now 📝
 *   download ⬇️ U+2B07                                     now 📥
 *   upload   ⬆️ U+2B06                                     now 📤
 *
 * `isValidComponentEmoji()` below encodes the rule, and the unit test enforces it
 * for every key, so a future edit cannot silently reintroduce one.
 */
export const UNICODE_EMOJI: Record<EmojiKey, string> = {
  play: '▶️', pause: '🎚️', stop: '🛑', skip: '⏩', previous: '⏪', queue: '🎵', volume: '🔊',
  loop: '🔁', loopOne: '🔂', shuffle: '🔀', loading: '⏳', success: '✅', error: '❌',
  online: '🟢', offline: '🔴', idle: '🟡', album: '💿', artist: '🎤', playlist: '📜',
  lyrics: '📝', equalizer: '🎛️', microphone: '🎙️', headphones: '🎧', crown: '👑',
  premium: '💎', verified: '✅', featured: '⭐', heart: '💜', history: '🕘', stats: '📊',
  settings: '🛠️', support: '🛟', sparkles: '✨', disc: '💽', radio: '📻', clock: '🕘',
  plus: '➕', trash: '🗑️', edit: '📝', download: '📥', upload: '📤', share: '🔗',
  search: '🔍', wave: '🌊', star: '⭐', fire: '🔥', bolt: '⚡'
};

/**
 * Codepoints Discord accepts as the first character of a component emoji.
 * Derived from Unicode Emoji_Presentation plus the ranges Discord documents for
 * message-component emoji. Kept explicit rather than as a loose numeric range
 * because a loose range let U+2630 (☰) through in an earlier review.
 */
const COMPONENT_EMOJI_SINGLES = new Set([
  0x231a, 0x231b, 0x23e9, 0x23ea, 0x23eb, 0x23ec, 0x23f0, 0x23f3,
  0x25aa, 0x25ab, 0x25b6, 0x25c0, 0x25fb, 0x25fc, 0x25fd, 0x25fe,
  0x2600, 0x2601, 0x2614, 0x2615, 0x2648, 0x2649, 0x264a, 0x264b, 0x264c, 0x264d,
  0x264e, 0x264f, 0x2650, 0x2651, 0x2652, 0x2653, 0x267f, 0x2693, 0x26a1, 0x26aa,
  0x26ab, 0x26bd, 0x26be, 0x26c4, 0x26c5, 0x26ce, 0x26d4, 0x26ea, 0x26f2, 0x26f3,
  0x26f5, 0x26fa, 0x26fd, 0x2705, 0x270a, 0x270b, 0x2728, 0x274c, 0x274e, 0x2753,
  0x2754, 0x2755, 0x2757, 0x2795, 0x2796, 0x2797, 0x27b0, 0x27bf, 0x2b1b, 0x2b1c,
  0x2b50, 0x2b55
]);

/** True when `value` is accepted by Discord as a button / select emoji. */
export function isValidComponentEmoji(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (CUSTOM_RE.test(trimmed)) return true;
  const first = [...trimmed][0];
  if (!first) return false;
  const cp = first.codePointAt(0)!;
  if (cp >= 0x1f000 && cp <= 0x1faff) return true; // SMP emoji
  return COMPONENT_EMOJI_SINGLES.has(cp);
}

/** Alias map for developer convenience: emoji('next') → skip. */
const ALIASES: Record<string, EmojiKey> = {
  next: 'skip', prev: 'previous', nowplaying: 'play', music: 'headphones', eq: 'equalizer',
  repeat: 'loop', repeatOne: 'loopOne', heart: 'heart', favourite: 'heart', favorite: 'heart'
};

export interface CustomEmojiConfig {
  /** key → raw Discord emoji (e.g. `<:meloPlay:123456789012345678>`) */
  custom?: Partial<Record<EmojiKey, string>>;
  /** optional overrides for unicode fallbacks, per guild */
  unicode?: Partial<Record<EmojiKey, string>>;
}

const CUSTOM_RE = /^<a?:[a-zA-Z0-9_]{2,32}:\d{17,20}>$/;

export function isValidCustomEmoji(value: string): boolean {
  return CUSTOM_RE.test(value.trim());
}

export class EmojiManager {
  private readonly custom: Partial<Record<EmojiKey, string>>;

  private readonly unicode: Partial<Record<EmojiKey, string>>;

  constructor(config: CustomEmojiConfig = {}) {
    this.custom = {};
    this.unicode = config.unicode ?? {};
    for (const [key, value] of Object.entries(config.custom ?? {})) {
      if (value && isValidCustomEmoji(value)) {
        this.custom[key as EmojiKey] = value;
      }
    }
  }

  /** Resolve an emoji, falling back gracefully and never throwing. */
  get(key: EmojiKey | string): string {
    const resolved = (ALIASES[key] ?? key) as EmojiKey;
    return this.custom[resolved] ?? this.unicode[resolved] ?? UNICODE_EMOJI[resolved] ?? '•';
  }

  /** Whether a custom (non-unicode) emoji is configured for the key. */
  isCustom(key: EmojiKey | string): boolean {
    const resolved = (ALIASES[key] ?? key) as EmojiKey;
    return Boolean(this.custom[resolved]);
  }

  /** Build a component unicode emoji object for buttons/selects. */
  componentEmoji(key: EmojiKey | string): { id?: string; name: string } {
    const resolved = (ALIASES[key] ?? key) as EmojiKey;
    const custom = this.custom[resolved];
    if (custom) {
      const match = /^<a?:([a-zA-Z0-9_]{2,32}):(\d{17,20})>$/.exec(custom);
      if (match) return { id: match[2]!, name: match[1]! };
    }
    return { name: this.get(resolved) };
  }

  static forGuild(guildConfig?: { customEmojis?: Partial<Record<EmojiKey, string>> } | null): EmojiManager {
    return new EmojiManager({ custom: guildConfig?.customEmojis ?? {} });
  }
}

export const defaultEmoji = new EmojiManager();
