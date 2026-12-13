import { describe, expect, it, vi } from 'vitest';
import { ChannelType, type Client } from 'discord.js';
import { VoiceStatusService } from '../../apps/bot/src/services/voice-status.js';
import type { Logger } from '../../apps/bot/src/utils/logger.js';

/**
 * Regression tests for a live console loop:
 *
 *   {"level":"warn","module":"voice-status","channelId":"1568944455745019909",
 *    "err":"channel type does not support status","msg":"voice status update failed"}
 *
 * repeated every 20 seconds. Two causes:
 *
 *  1. The guard was `'setStatus' in channel`. discord.js 14 has no channel
 *     `setStatus` at all, so the check was always false — it could not
 *     distinguish a voice channel from a stage channel.
 *  2. Nothing blocked the channel, so the ticker retried forever.
 */

const silentLog = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
  child: vi.fn()
} as unknown as Logger;

function fakeClient(type: ChannelType) {
  const patch = vi.fn().mockResolvedValue({});
  const client = {
    channels: { cache: new Map([['chan-1', { id: 'chan-1', type }]]) },
    rest: { patch }
  } as unknown as Client;
  return { client, patch };
}

const snapshot = {
  voiceChannelId: 'chan-1',
  paused: false,
  current: {
    encoded: null,
    info: { identifier: 'x', title: 'Song', author: 'Artist', durationMs: 1000 }
  }
} as never;

describe('VoiceStatusService', () => {
  it('PATCHes the channel status for a normal voice channel', async () => {
    const { client, patch } = fakeClient(ChannelType.GuildVoice);
    const service = new VoiceStatusService(client, silentLog);

    const state = await service.apply(snapshot, true);

    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledWith('/channels/chan-1', { body: { status: expect.stringContaining('Song') } });
    expect(state?.error).toBeNull();
  });

  it('refuses a stage channel and blocks it so the ticker stops retrying', async () => {
    const { client, patch } = fakeClient(ChannelType.GuildStageVoice);
    const service = new VoiceStatusService(client, silentLog);

    const first = await service.apply(snapshot, true);
    expect(first?.error).toBe('channel type does not support status');
    expect(patch).not.toHaveBeenCalled();

    // Second tick: blocked, so no repeat log and no repeat request.
    await service.apply(snapshot);
    await service.apply(snapshot);
    expect(service.isBlocked('chan-1')).toBe(true);
    expect(patch).not.toHaveBeenCalled();
  });

  it('refuses a media channel', async () => {
    const { client, patch } = fakeClient(ChannelType.GuildMedia);
    const service = new VoiceStatusService(client, silentLog);
    await service.apply(snapshot, true);
    expect(patch).not.toHaveBeenCalled();
    expect(service.isBlocked('chan-1')).toBe(true);
  });

  it('logs the unsupported type once, not once per tick', async () => {
    const log = { ...silentLog, info: vi.fn() } as unknown as Logger;
    const { client } = fakeClient(ChannelType.GuildStageVoice);
    const service = new VoiceStatusService(client, log);

    await service.apply(snapshot, true);
    await service.apply(snapshot);
    await service.apply(snapshot);

    expect((log.info as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });

  it('blocks the channel after a permission error so it stops retrying', async () => {
    const { client, patch } = fakeClient(ChannelType.GuildVoice);
    patch.mockRejectedValueOnce(new Error('Missing Permissions'));
    const service = new VoiceStatusService(client, silentLog);

    const state = await service.apply(snapshot, true);
    expect(state?.error).toMatch(/Missing Permissions/);
    expect(service.isBlocked('chan-1')).toBe(true);

    await service.apply(snapshot, true);
    // force=true bypasses the block, so a manual retry is still possible.
    expect(patch).toHaveBeenCalledTimes(2);
  });

  it('reports an uncached channel without calling the API', async () => {
    const patch = vi.fn();
    const client = { channels: { cache: new Map() }, rest: { patch } } as unknown as Client;
    const service = new VoiceStatusService(client, silentLog);
    const state = await service.apply(snapshot, true);
    expect(state?.error).toBe('channel not cached');
    expect(patch).not.toHaveBeenCalled();
  });
});
