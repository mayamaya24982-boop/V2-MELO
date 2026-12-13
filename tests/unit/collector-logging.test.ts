import { describe, expect, it, vi } from 'vitest';
import { DatabaseCollector } from '../../apps/bot/src/music/collector.js';
import type { Logger } from '../../apps/bot/src/utils/logger.js';

/**
 * The live console showed this line *after* the "further failures are not
 * logged" fix shipped:
 *
 *   {"module":"collector","err":"Invalid URL","msg":"failed to record history"}
 *
 * Only `saveSession` had been routed through the shared reporter; `saveHistory`
 * still logged every failure. These tests pin every persistence path.
 */

const silent = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), child: vi.fn() }) as unknown as Logger;

const track = {
  key: 'youtube:abc',
  encoded: null,
  info: { identifier: 'abc', title: 'Song', author: 'Artist', durationMs: 200000, uri: null, artworkUrl: null, albumName: null, sourceName: 'youtube', isStream: false },
  requester: { id: '42', username: 'ada' }
} as never;

function failingDb() {
  return {
    music: { recordPlay: vi.fn().mockRejectedValue(new Error('Invalid URL')) },
    sessions: { save: vi.fn().mockRejectedValue(new Error('Invalid URL')), clear: vi.fn().mockResolvedValue(undefined), load: vi.fn().mockResolvedValue(null) }
  } as never;
}

describe('DatabaseCollector persistence logging', () => {
  it('logs a history write failure once, not on every track', async () => {
    const log = silent();
    const collector = new DatabaseCollector(failingDb(), {} as never, log);

    for (let i = 0; i < 5; i++) {
      await collector.saveHistory({ guildId: 'g', track, playedMs: 120_000, completed: true });
    }

    expect((log.warn as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
    const [payload] = (log.warn as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(payload.err).toBe('Invalid URL');
    expect(payload.hint).toMatch(/DATABASE_URL/);
  });

  it('logs a session save failure once', async () => {
    const log = silent();
    const collector = new DatabaseCollector(failingDb(), {} as never, log);
    for (let i = 0; i < 4; i++) {
      await collector.saveSession('g', { guildId: 'g', currentPositionMs: 0, queue: [], autoplay: false, repeat: 'off' } as never);
    }
    expect((log.warn as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });

  it('does not log when persistence works', async () => {
    const log = silent();
    const db = {
      music: { recordPlay: vi.fn().mockResolvedValue(undefined) },
      sessions: { save: vi.fn().mockResolvedValue(undefined), clear: vi.fn().mockResolvedValue(undefined), load: vi.fn().mockResolvedValue(null) }
    } as never;
    const collector = new DatabaseCollector(db, {} as never, log);
    await collector.saveHistory({ guildId: 'g', track, playedMs: 120_000, completed: true });
    await collector.saveSession('g', { guildId: 'g', currentPositionMs: 0, queue: [], autoplay: false, repeat: 'off' } as never);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('logs again after a recovery, then a new failure', async () => {
    const log = silent();
    const recordPlay = vi.fn()
      .mockRejectedValueOnce(new Error('Invalid URL'))
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Invalid URL'));
    const collector = new DatabaseCollector(
      { music: { recordPlay }, sessions: { save: vi.fn(), clear: vi.fn(), load: vi.fn() } } as never,
      {} as never,
      log
    );
    await collector.saveHistory({ guildId: 'g', track, playedMs: 120_000, completed: true });
    await collector.saveHistory({ guildId: 'g', track, playedMs: 120_000, completed: true });
    await collector.saveHistory({ guildId: 'g', track, playedMs: 120_000, completed: true });
    expect((log.warn as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(2);
  });
});
