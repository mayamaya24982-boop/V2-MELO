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

export const UNICODE_EMOJI: Record<EmojiKey, string> = {
  play: '▶️', pause: '⏸️', stop: '⏹️', skip: '⏭️', previous: '⏮️', queue: '☰', volume: '🔊',
  loop: '🔁', loopOne: '🔂', shuffle: '🔀', loading: '⏳', success: '✅', error: '❌',
  online: '🟢', offline: '🔴', idle: '🟡', album: '💿', artist: '🎤', playlist: '📜',
  lyrics: '📝', equalizer: '🎛️', microphone: '🎙️', headphones: '🎧', crown: '👑',
  premium: '💎', verified: '✅', featured: '⭐', heart: '💜', history: '🕘', stats: '📊',
  settings: '⚙️', support: '🛟', sparkles: '✨', disc: '💽', radio: '📻', clock: '⏱️',
  plus: '➕', trash: '🗑️', edit: '✏️', download: '⬇️', upload: '⬆️', share: '🔗',
  search: '🔍', wave: '🌊', star: '⭐', fire: '🔥', bolt: '⚡'
};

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
