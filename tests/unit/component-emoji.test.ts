import { describe, expect, it } from 'vitest';
import { EmojiManager, EMOJI_KEYS, UNICODE_EMOJI, isValidComponentEmoji } from '@melo/shared';

/**
 * Discord rejects a whole message when one component carries an emoji it does
 * not accept, with:
 *   Invalid Form Body / components[N].components[M].emoji.name
 *   [COMPONENT_INVALID_EMOJI]: Invalid emoji
 *
 * Observed in production on /equalizer: components[3].components[2] was the
 * "Queue" button, whose emoji was U+2630 (☰) — a typographic symbol rather than
 * an emoji. Ten of the 47 registry entries were in that class.
 *
 * These tests encode Discord's rule so the registry cannot regress.
 */

describe('registry entries are valid Discord component emoji', () => {
  it('every key passes the component rule', () => {
    const invalid = Object.entries(UNICODE_EMOJI)
      .filter(([, value]) => !isValidComponentEmoji(value))
      .map(([key, value]) => `${key}=${value}`);
    expect(invalid).toEqual([]);
  });

  it('covers every declared key', () => {
    for (const key of EMOJI_KEYS) expect(UNICODE_EMOJI[key]).toBeTruthy();
  });

  it('rejects the exact codepoints that caused the production failure', () => {
    // Typographic symbols with no emoji property at all.
    for (const bad of ['☰', '✏️', '⚙️', '⬇️', '⬆️', '🔗']) {
      // 🔗 (U+1F517) is a real emoji; the rest are not.
      if (bad === '🔗') continue;
      expect(isValidComponentEmoji(bad), `${bad} should be rejected`).toBe(false);
    }
  });

  it('rejects the media controls that lack Emoji_Presentation', () => {
    for (const bad of ['⏸️', '⏹️', '⏭️', '⏮️', '⏱️', '⏯️']) {
      expect(isValidComponentEmoji(bad), `${bad} should be rejected`).toBe(false);
    }
  });

  it('accepts the replacements actually used', () => {
    for (const good of ['▶️', '⏩', '⏪', '🎵', '🛑', '🎚️', '🛠️', '📝', '📥', '📤', '🕘']) {
      expect(isValidComponentEmoji(good), `${good} should be accepted`).toBe(true);
    }
  });

  it('accepts a well-formed custom emoji and rejects a malformed one', () => {
    expect(isValidComponentEmoji('<:meloPlay:123456789012345678>')).toBe(true);
    expect(isValidComponentEmoji('<a:meloSpin:123456789012345678>')).toBe(true);
    expect(isValidComponentEmoji('<:broken:123>')).toBe(false);
    expect(isValidComponentEmoji('<:noid>')).toBe(false);
  });

  it('rejects empty and whitespace-only values', () => {
    expect(isValidComponentEmoji('')).toBe(false);
    expect(isValidComponentEmoji('   ')).toBe(false);
  });
});

describe('EmojiManager never emits an invalid component emoji', () => {
  it('falls back to the corrected unicode table', () => {
    const manager = EmojiManager.forGuild(null);
    for (const key of EMOJI_KEYS) {
      expect(isValidComponentEmoji(manager.get(key)), `get(${key})`).toBe(true);
    }
  });

  it('rejects an invalid custom emoji and falls back instead of using it', () => {
    // A guild can supply garbage through config; it must never reach Discord.
    const manager = EmojiManager.forGuild({ customEmojis: { queue: '☰' } });
    const resolved = manager.get('queue');
    expect(resolved).not.toBe('☰');
    expect(isValidComponentEmoji(resolved)).toBe(true);
  });

  it('accepts a valid custom emoji', () => {
    const manager = EmojiManager.forGuild({
      customEmojis: { queue: '<:meloQueue:123456789012345678>' }
    });
    expect(manager.get('queue')).toBe('<:meloQueue:123456789012345678>');
  });
});
