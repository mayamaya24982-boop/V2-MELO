import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MusicEngine, type Collector, type SessionPersistState } from '../../apps/bot/src/music/engine.js';
import { FakeGateway, makeTrack, setCatalog } from '../helpers/fake-gateway.js';
import type { NormalizedTrack } from '@melo/shared';

const GUILD = 'guild-1';

function makeCollector(): Collector & { history: Array<{ track: NormalizedTrack; playedMs: number; completed: boolean }>; persisted: SessionPersistState | null } {
  const history: Array<{ track: NormalizedTrack; playedMs: number; completed: boolean }> = [];
  let persisted: SessionPersistState | null = null;
  return {
    history,
    get persisted() {
      return persisted;
    },
    async saveHistory(entry) {
      history.push({ track: entry.track, playedMs: entry.playedMs, completed: entry.completed });
    },
    async saveSession(_guildId, state) {
      persisted = state;
    },
    async loadSession() {
      return persisted;
    },
    addAutoplayHistory() {},
    async searchRelated() {
      return [makeTrack('auto-1', 'Autoplay Track')];
    }
  };
}

function setup(overrides: { maxQueueSize?: number } = {}) {
  const gateway = new FakeGateway();
  gateway.catalog = [makeTrack('a', 'Alpha', 'Artist A'), makeTrack('b', 'Beta', 'Artist B'), makeTrack('c', 'Gamma', 'Artist C')];
  const collector = makeCollector();
  const onSnapshot = vi.fn();
  const engine = new MusicEngine({
    gateway,
    collector,
    limits: { maxQueueSize: overrides.maxQueueSize ?? 500, maxVolume: 200, defaultVolume: 80 },
    onSnapshot
  });
  return { gateway, collector, engine, onSnapshot };
}

const requester = { id: 'user-1', username: 'Listener' };

describe('MusicEngine playback lifecycle', () => {
  beforeEach(() => vi.clearAllMocks());

  it('plays a query into the voice channel and starts playback immediately', async () => {
    const { engine, gateway } = setup();
    const result = await engine.play({
      guildId: GUILD,
      guildName: 'Server',
      voiceChannelId: 'vc-1',
      requester,
      query: 'Alpha'
    });
    expect(result.startedNow).toBe(true);
    expect(gateway.joined.get(GUILD)).toBe('vc-1');
    expect(gateway.current?.track.info.title).toBe('Alpha');
    const snapshot = await engine.snapshot(GUILD);
    expect(snapshot?.status).toBe('playing');
    expect(snapshot?.current?.info.title).toBe('Alpha');
  });

  it('queues additional tracks and reports queue order with requesters', async () => {
    const { engine, gateway } = setup();
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'all:' });
    setCatalog(gateway, [makeTrack('d', 'Delta', 'Artist D')]);
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester: { id: 'user-2', username: 'Second' }, query: 'Delta' });
    const queue = await engine.queueTracks(GUILD);
    expect(queue.map((t) => t.info.title)).toEqual(['Beta', 'Gamma', 'Delta']); // Alpha is playing
    expect(gateway.queue[2]?.info.title).toBe('Delta');
    expect(queue[0]?.requester?.id).toBe('user-1');
    expect(queue[2]?.requester?.id).toBe('user-2');
  });

  it('detects duplicates and refuses to double-queue the same track', async () => {
    const { engine } = setup();
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'Alpha' });
    const dup = await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'Alpha' });
    expect(dup.added).toHaveLength(0);
    expect(dup.duplicateOf).toBe(0);
  });

  it('enforces the queue size limit', async () => {
    const { engine, gateway } = setup({ maxQueueSize: 2 });
    const first = await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'all:' });
    expect(first.added).toHaveLength(2); // one starts playing, one queued
    setCatalog(gateway, [makeTrack('d', 'Delta', 'Artist D'), makeTrack('e', 'Echo', 'Artist E')]);
    await expect(
      engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'all:' })
    ).rejects.toThrow('QUEUE_FULL');
  });

  it('pause, resume and volume produce correct snapshots', async () => {
    const { engine } = setup();
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'Alpha' });
    expect(await engine.pause(GUILD)).toBe(true);
    let snapshot = await engine.snapshot(GUILD);
    expect(snapshot?.paused).toBe(true);
    expect(snapshot?.status).toBe('paused');
    expect(await engine.pause(GUILD)).toBe(false);
    expect(await engine.resume(GUILD)).toBe(true);
    snapshot = await engine.snapshot(GUILD);
    expect(snapshot?.status).toBe('playing');
    expect(await engine.setVolume(GUILD, 500)).toBe(200); // clamped to maxVolume
    expect((await engine.snapshot(GUILD))?.volume).toBe(200);
  });

  it('skip advances to the next queue track and stores previous', async () => {
    const { engine, gateway } = setup();
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'Alpha' });
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'Beta' });
    await engine.skip(GUILD);
    const snapshot = await engine.snapshot(GUILD);
    expect(snapshot?.current?.info.title).toBe('Beta');
    expect(snapshot?.history.length).toBeGreaterThan(0);
    expect(gateway.current?.track.info.title).toBe('Beta');
  });

  it('previous restores the last track at its saved position', async () => {
    const { engine, gateway } = setup();
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'Alpha' });
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'Beta' });
    gateway.positionMs = 65_000;
    await engine.skip(GUILD);
    const restored = await engine.previous(GUILD);
    expect(restored?.info.title).toBe('Alpha');
    expect(gateway.positionMs).toBe(65_000);
  });

  it('records listening history when a track is skipped', async () => {
    const { engine, collector } = setup();
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'Alpha' });
    await engine.skip(GUILD);
    expect(collector.history).toHaveLength(1);
    expect(collector.history[0]?.completed).toBe(false);
  });

  it('repeats the current track when repeat mode is track', async () => {
    const { engine, gateway } = setup();
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'Alpha' });
    await engine.setRepeat(GUILD, 'track');
    const outcome = await engine.handleTrackEnd(GUILD, 'finished');
    expect(outcome).toBe('repeated');
    expect(gateway.current?.track.info.title).toBe('Alpha');
  });

  it('autoplay pulls a related track when the queue is empty', async () => {
    const { engine } = setup();
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'Alpha' });
    await engine.clearQueue(GUILD);
    await engine.toggleAutoplay(GUILD, true);
    const outcome = await engine.handleTrackEnd(GUILD, 'finished');
    expect(outcome).toBe('autoplayed');
    const snapshot = await engine.snapshot(GUILD);
    expect(snapshot?.current?.info.title).toBe('Autoplay Track');
  });

  it('stops and clears state without autoplay', async () => {
    const { engine, gateway } = setup();
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'Alpha' });
    await engine.clearQueue(GUILD);
    await engine.handleTrackEnd(GUILD, 'finished');
    const snapshot = await engine.snapshot(GUILD);
    expect(snapshot?.status).toBe('idle');
    expect(gateway.current).toBeNull();
  });

  it('moves and removes queue entries while keeping the mirror accurate', async () => {
    const { engine } = setup();
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'all:' });
    // queue is [Beta, Gamma]; promote Gamma before Beta
    await engine.moveInQueue(GUILD, 1, 0);
    expect((await engine.queueTracks(GUILD)).map((t) => t.info.title)).toEqual(['Gamma', 'Beta']);
    const removed = await engine.removeFromQueue(GUILD, 0);
    expect(removed?.info.title).toBe('Gamma');
    expect((await engine.queueTracks(GUILD)).map((t) => t.info.title)).toEqual(['Beta']);
  });

  it('applies presets through the gateway with a computed anti-clip preamp', async () => {
    const { engine, gateway } = setup();
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'Alpha' });
    const config = await engine.applyPreset(GUILD, 'bass-boost');
    expect(gateway.filters?.bands.some((b) => b > 0)).toBe(true);
    expect(config.preamp).toBeLessThanOrEqual(1);
    expect((await engine.snapshot(GUILD))?.filters.presetId).toBe('bass-boost');
  });

  it('persists a recoverable session snapshot', async () => {
    const { engine, collector } = setup();
    await engine.play({ guildId: GUILD, guildName: 'S', voiceChannelId: 'vc-1', requester, query: 'Alpha' });
    await engine.persistSession(GUILD);
    expect(collector.persisted?.voiceChannelId).toBe('vc-1');
    expect(collector.persisted?.currentEncoded).toContain('Alpha');
  });
});
