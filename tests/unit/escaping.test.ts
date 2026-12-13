import { describe, expect, it } from 'vitest';
import { escapeMarkdown } from '@melo/shared';
import { requesterName, stateChips } from '../../apps/bot/src/player/design.js';
import { EmojiManager } from '@melo/shared';
import type { NormalizedTrack } from '@melo/shared';

/**
 * Regression tests for a live failure:
 *
 *   {"level":"error","module":"commands","err":"Cannot read properties of
 *    undefined (reading 'replace')","command":"nowplaying",...}
 *
 * `/nowplaying` renders `requesterName(track)`, which called
 * `escapeMarkdown(track.requester.username)`. The requester object came from
 * Lavalink `userData`, which round-trips as plain JSON — the TypeScript type
 * says `username: string`, but nothing at runtime enforces it. One absent
 * field turned the whole command into a generic "command failed".
 */
describe('escapeMarkdown', () => {
  it('still escapes markdown for real input', () => {
    expect(escapeMarkdown('a_b*c')).toBe('a\\_b\\*c');
  });

  it('returns an empty string for missing values instead of throwing', () => {
    // Every one of these crashed before: `.replace` on a non-string.
    for (const value of [undefined, null, '']) {
      expect(() => escapeMarkdown(value as unknown as string)).not.toThrow();
      expect(escapeMarkdown(value as unknown as string)).toBe('');
    }
  });

  it('coerces non-string values rather than throwing', () => {
    expect(escapeMarkdown(42 as unknown as string)).toBe('42');
  });
});

describe('requesterName', () => {
  const base = {
    encoded: null,
    info: {
      identifier: 'x',
      title: 'Song',
      author: 'Artist',
      durationMs: 1000,
      uri: null,
      artworkUrl: null,
      albumName: null,
      sourceName: 'youtube',
      isStream: false
    }
  } as unknown as NormalizedTrack;

  it('uses AutoPlay when there is no requester', () => {
    expect(requesterName({ ...base, requester: null })).toBe('AutoPlay');
  });

  it('returns the username when present', () => {
    expect(requesterName({ ...base, requester: { id: '1', username: 'ada' } })).toBe('ada');
  });

  it('does not throw when a requester object has no username', () => {
    // This is the exact live shape: `{ id }` from Lavalink userData.
    const track = { ...base, requester: { id: '1' } } as unknown as NormalizedTrack;
    expect(() => requesterName(track)).not.toThrow();
    expect(requesterName(track)).toBe('AutoPlay');
  });

  it('does not throw when username is an empty string', () => {
    const track = { ...base, requester: { id: '1', username: '' } } as unknown as NormalizedTrack;
    expect(requesterName(track)).toBe('AutoPlay');
  });
});

describe('stateChips', () => {
  const emoji = new EmojiManager();
  const snapshot = (over: Record<string, unknown>) =>
    ({
      paused: false,
      repeat: 'off',
      autoplay: false,
      djMode: false,
      current: null,
      filters: { enabled: false, presetId: null, bands: [] },
      ...over
    }) as never;

  it('renders no chips when nothing is active', () => {
    expect(stateChips(snapshot({}), emoji)).toBe('');
  });

  it('renders a paused chip', () => {
    expect(stateChips(snapshot({ paused: true }), emoji)).toContain('PAUSED');
  });

  it('tolerates a snapshot with no current track', () => {
    expect(() => stateChips(snapshot({}), emoji)).not.toThrow();
  });
});
