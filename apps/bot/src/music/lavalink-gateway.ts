import { LavalinkManager, type Player, type Track, type UnresolvedTrack } from 'lavalink-client';
import type { Client } from 'discord.js';
import type { FilterConfig, NormalizedTrack, RepeatModeValue } from '@melo/shared';
import { clamp, EQ_FREQUENCIES, trackKey } from '@melo/shared';
import type { AddTracksOptions, AudioGateway, JoinOptions, PlayOptions, ResolvedTrack, SearchOutcome } from './gateway.js';
import { normalizeTrack, type LavalinkTrack } from './normalize.js';
import type { Logger } from '../utils/logger.js';

/**
 * Interpret a node disconnect reason.
 *
 * Kept pure so it can be tested without a socket. Lavalink closes the
 * WebSocket with code 1000 and reason `lavalink-error` when it accepts the
 * connection and then refuses it — in practice a password mismatch, or an
 * unhealthy server. lavalink-client reconnects for any 1000 close that is not
 * an explicit `Node-Destroy`, so the cycle repeats forever and the raw reason
 * never says what to fix.
 */
export type DisconnectKind = 'rejected' | 'dropped';

export interface DisconnectVerdict {
  kind: DisconnectKind;
  hint: string | null;
}

export function classifyDisconnect(reason: unknown): DisconnectVerdict {
  const text = String((reason as { reason?: string } | null | undefined)?.reason ?? '');
  if (/lavalink-error/i.test(text)) {
    return {
      kind: 'rejected',
      hint:
        'Lavalink closed the connection with an error. The usual cause is LAVALINK_PASSWORD not matching lavalink.server.password in application.yml — compare them character by character, including case. If they match, Lavalink itself is unhealthy: restart it and read its own log.'
    };
  }
  return { kind: 'dropped', hint: null };
}

/**
 * Real audio gateway backed by Lavalink v4 (>= 4.2.0 required for DAVE).
 * All Discord voice encryption is handled by the node; this class only issues
 * commands and translates state into MELO's normalised models.
 */
export class LavalinkGateway implements AudioGateway {
  readonly manager: LavalinkManager;

  constructor(
    private readonly client: Client,
    private readonly log: Logger,
    options: {
      nodes: Array<{ id: string; host: string; port: number; authorization: string; secure: boolean }>;
      defaultSearchSource: string;
      spotify?: { clientId: string; clientSecret: string } | null;
    }
  ) {
    this.manager = new LavalinkManager({
      nodes: options.nodes.map((node) => ({
        id: node.id,
        host: node.host,
        port: node.port,
        authorization: node.authorization,
        secure: node.secure,
        // Bounded: an auth failure produced an unbounded reconnect loop
        // (~8 cycles in 4s locally, one every ~5s in the live console).
        // 8 attempts over a minute either recovers from a restart or gives up
        // and reports why, instead of hammering the node forever.
        retryAmount: 8,
        retryDelay: 5000,
        retryTimespan: 60_000,
        requestTimeout: 12_000
      })),
      sendToShard: (guildId, payload) => {
        const guild = this.client.guilds.cache.get(guildId);
        // v4.2+ DAVE requires channelId on the voice state payload
        if (guild) guild.shard.send(payload as never);
      },
      autoSkip: true,
      autoSkipOnResolveError: true,
      emitNewSongsOnly: false,
      playerOptions: {
        applyVolumeAsFilter: false,
        clientBasedPositionUpdateInterval: 150,
        defaultSearchPlatform: (options.defaultSearchSource || 'ytmsearch') as never,
        onDisconnect: {
          autoReconnect: true,
          autoReconnectOnlyWithTracks: false,
          destroyPlayer: false
        },
        onEmptyQueue: {
          destroyAfterMs: 60_000
        },
        useUnresolvedData: true
      },
      queueOptions: {
        maxPreviousTracks: 25
      }
    });

    this.manager.nodeManager.on('error', (node, error) => {
      this.log.error({ node: node?.id, err: error }, 'lavalink node error');
    });
    this.manager.nodeManager.on('connect', (node) => {
      this.log.info({ node: node.id }, 'lavalink node connected');
    });
    this.manager.nodeManager.on('disconnect', (node, reason) => {
      const verdict = classifyDisconnect(reason);
      if (verdict.kind === 'rejected') {
        this.log.error(
          { node: node.id, code: (reason as { code?: number } | undefined)?.code, err: (reason as { reason?: string })?.reason, hint: verdict.hint },
          'lavalink rejected the connection'
        );
        return;
      }
      this.log.warn({ node: node.id, reason }, 'lavalink node disconnected');
    });
  }

  /** Must run before login so voice updates are forwarded. */
  init(readyUserId: string): void {
    this.manager.init({ id: readyUserId, username: this.client.user?.username ?? 'MELO' });
  }

  sendRaw(data: unknown): void {
    void this.manager.sendRawData(data as never);
  }

  private player(guildId: string): Player {
    const player = this.manager.getPlayer(guildId);
    if (!player) throw new Error('NOT_CONNECTED');
    return player;
  }

  async search(query: string, requester: { id: string; username: string }): Promise<SearchOutcome> {
    // search works without a player: pick any connected node
    const probe = [...this.manager.nodeManager.nodes.values()].find((node) => node.connected);
    if (!probe) throw new Error('NO_AUDIO_NODE');
    const result = await probe.search({ query }, requester);
    if (!result || result.loadType === 'error') {
      throw new Error(`SEARCH_FAILED:${'exception' in (result ?? {}) ? (result as { exception?: { message?: string } }).exception?.message ?? 'unknown' : 'unknown'}`);
    }
    if (result.loadType === 'empty') return { tracks: [], sourceName: 'search' };
    const tracks = 'tracks' in result ? (result.tracks as Array<Track | UnresolvedTrack>) : [];
    return {
      tracks: tracks.map((track) => this.toResolved(track)),
      playlistName: 'playlist' in result && result.playlist ? result.playlist.name : null,
      sourceName: (result as { playlist?: { name?: string } }).playlist?.name ? 'playlist' : 'search'
    };
  }

  private toResolved(track: Track | UnresolvedTrack): ResolvedTrack {
    const raw = track as unknown as LavalinkTrack;
    return {
      encoded: raw.encoded ?? null,
      info: {
        identifier: raw.info?.identifier ?? 'unknown',
        title: raw.info?.title ?? 'Unknown track',
        author: raw.info?.author ?? 'Unknown artist',
        durationMs: typeof raw.info?.duration === 'number' ? raw.info.duration : 0,
        uri: raw.info?.uri ?? null,
        artworkUrl: normalizeTrack(raw, null).info.artworkUrl,
        albumName: raw.info?.albumName ?? null,
        sourceName: raw.info?.sourceName ?? null,
        isStream: raw.info?.isStream === true
      }
    };
  }

  async join(options: JoinOptions): Promise<void> {
    const existing = this.manager.getPlayer(options.guildId);
    if (existing) {
      if (existing.voiceChannelId !== options.voiceChannelId) {
        await existing.changeVoiceState({ voiceChannelId: options.voiceChannelId });
      }
      if (options.textChannelId) existing.textChannelId = options.textChannelId;
      if (!existing.connected) await existing.connect();
      return;
    }
    const player = this.manager.createPlayer({
      guildId: options.guildId,
      voiceChannelId: options.voiceChannelId,
      textChannelId: options.textChannelId ?? undefined,
      selfDeaf: options.selfDeaf ?? true,
      selfMute: options.selfMute ?? false,
      volume: 80,
      instaUpdateFiltersFix: true
    });
    await player.connect();
  }

  async leave(guildId: string): Promise<void> {
    const player = this.manager.getPlayer(guildId);
    if (!player) return;
    await player.destroy('MELO left the voice channel', true);
  }

  async playNow(guildId: string, track: ResolvedTrack, options: PlayOptions = {}): Promise<void> {
    const player = this.player(guildId);
    const trackObject = this.buildTrack(player, track);
    await player.play({
      track: trackObject,
      position: options.startMs,
      paused: options.pause,
      ...(options.requester ? { requester: options.requester } : {})
    } as never);
  }

  async addTracks(guildId: string, tracks: ResolvedTrack[], options: AddTracksOptions = {}): Promise<void> {
    const player = this.player(guildId);
    const objects = tracks.map((track) => {
      const built = this.buildTrack(player, track);
      if (options.requester) (built as unknown as { userData?: Record<string, unknown> }).userData = { requester: options.requester };
      return built;
    });
    await player.queue.add(objects as never, options.index);
  }

  /** Build a playable Track from MELO's normalised model using the manager utils. */
  private buildTrack(player: Player, track: ResolvedTrack): Track {
    const data = {
      encoded: track.encoded ?? undefined,
      info: {
        identifier: track.info.identifier,
        title: track.info.title,
        author: track.info.author,
        duration: track.info.durationMs,
        uri: track.info.uri ?? undefined,
        artworkUrl: track.info.artworkUrl ?? undefined,
        albumName: track.info.albumName ?? undefined,
        sourceName: track.info.sourceName ?? undefined,
        isStream: track.info.isStream ?? false,
        isSeekable: !track.info.isStream
      },
      pluginInfo: {}
    };
    void player;
    return this.manager.utils.buildTrack(data as never, track.info as never);
  }

  async pause(guildId: string): Promise<boolean> {
    const player = this.player(guildId);
    if (!player.playing || player.paused) return false;
    await player.pause();
    return true;
  }

  async resume(guildId: string): Promise<boolean> {
    const player = this.player(guildId);
    if (!player.paused) return false;
    await player.resume();
    return true;
  }

  async seek(guildId: string, positionMs: number): Promise<void> {
    const player = this.player(guildId);
    await player.seek(Math.max(0, positionMs));
  }

  async stop(guildId: string, options: { clearQueue?: boolean } = {}): Promise<void> {
    const player = this.player(guildId);
    await player.stopPlaying(options.clearQueue ?? false, false);
  }

  async skip(guildId: string, toIndex?: number): Promise<boolean> {
    const player = this.player(guildId);
    if (typeof toIndex === 'number') {
      if (toIndex < 0 || toIndex >= player.queue.tracks.length) return false;
      await player.skip(toIndex + 1);
      return true;
    }
    if (!player.queue.current && player.queue.tracks.length === 0) return false;
    await player.skip();
    return true;
  }

  async setVolume(guildId: string, volume: number): Promise<void> {
    const player = this.player(guildId);
    await player.setVolume(clamp(Math.round(volume), 0, 1000));
  }

  async setRepeat(guildId: string, mode: RepeatModeValue): Promise<void> {
    const player = this.player(guildId);
    await player.setRepeatMode(mode as never);
  }

  getRepeat(guildId: string): RepeatModeValue {
    const player = this.manager.getPlayer(guildId);
    return (player?.repeatMode as RepeatModeValue) ?? 'off';
  }

  async shuffle(guildId: string): Promise<number> {
    const player = this.player(guildId);
    return player.queue.shuffle();
  }

  async removeTrack(guildId: string, index: number): Promise<NormalizedTrack | null> {
    const player = this.player(guildId);
    const track = player.queue.tracks[index];
    if (!track) return null;
    await player.queue.splice(index, 1);
    return normalizeTrack(track as unknown as LavalinkTrack, null);
  }

  async moveTrack(guildId: string, from: number, to: number): Promise<boolean> {
    const player = this.player(guildId);
    const tracks = player.queue.tracks;
    if (from < 0 || from >= tracks.length) return false;
    const target = clamp(Math.round(to), 0, tracks.length - 1);
    const spliced = await player.queue.splice(from, 1);
    const moved = Array.isArray(spliced) ? spliced[0] : spliced;
    if (!moved) return false;
    await player.queue.add(moved as never, target);
    return true;
  }

  async clearQueue(guildId: string): Promise<number> {
    const player = this.player(guildId);
    const size = player.queue.tracks.length;
    await player.queue.splice(0, size);
    return size;
  }

  async setFilters(guildId: string, config: FilterConfig): Promise<void> {
    const player = this.player(guildId);
    const fm = player.filterManager;
    if (!config.enabled) {
      await fm.resetFilters();
      return;
    }
    await fm.setEQ(EQ_FREQUENCIES.map((frequency, index) => ({ band: index, gain: clamp(config.bands[index] ?? 0, -12, 12) })));
    const e = config.effects;
    if (e.timescale || e.nightcore || e.vaporwave) {
      const ts = e.timescale ?? { speed: e.nightcore ? 1.2 : 0.82, pitch: e.nightcore ? 1.2 : 0.82, rate: 1 };
      fm.data.timescale = { speed: ts.speed, pitch: ts.pitch, rate: ts.rate };
    } else {
      fm.data.timescale = undefined;
    }
    fm.data.tremolo = e.tremolo ? { frequency: e.tremolo.frequency, depth: e.tremolo.depth } : undefined;
    fm.data.vibrato = e.vibrato ? { frequency: e.vibrato.frequency, depth: e.vibrato.depth } : undefined;
    fm.data.rotation = e.rotation ? { rotationHz: e.rotation.rotationHz } : undefined;
    fm.data.lowPass = e.lowPass ? { smoothing: e.lowPass.smoothing } : undefined;
    fm.data.karaoke = e.karaoke ? { level: 1, monoLevel: 1, filterBand: 220, filterWidth: 100 } : undefined;
    fm.data.distortion = e.distortion ?? undefined;
    fm.data.channelMix = e.channelMix ?? undefined;
    // filter-level volume doubles as anti-clipping preamp
    fm.data.volume = config.preamp < 0.999 ? config.preamp : undefined;
    await fm.applyPlayerFilters();
  }

  async getPosition(guildId: string): Promise<number> {
    const player = this.manager.getPlayer(guildId);
    return player ? player.position : 0;
  }

  async isPlaying(guildId: string): Promise<boolean> {
    const player = this.manager.getPlayer(guildId);
    return Boolean(player && (player.playing || player.paused));
  }

  async isPaused(guildId: string): Promise<boolean> {
    return this.manager.getPlayer(guildId)?.paused ?? false;
  }

  async currentTrack(guildId: string): Promise<NormalizedTrack | null> {
    const player = this.manager.getPlayer(guildId);
    const current = player?.queue.current as unknown as LavalinkTrack | undefined | null;
    if (!current) return null;
    const requester = (current.userData?.requester as NormalizedTrack['requester']) ?? null;
    return normalizeTrack(current, requester);
  }

  async queueLength(guildId: string): Promise<number> {
    return this.manager.getPlayer(guildId)?.queue.tracks.length ?? 0;
  }

  async nodeHealth(): Promise<Array<{ id: string; connected: boolean; players: number; pingMs: number | null; penalty?: number | null }>> {
    const nodes = [...this.manager.nodeManager.nodes.values()];
    return nodes.map((node) => {
      const players = [...this.manager.players.values()].filter((p) => p.node?.id === node.id);
      // node-level RTT isn't in NodeStats; use the lowest player ping as a proxy
      const pings = players.map((p) => p.ping?.lavalink).filter((v): v is number => typeof v === 'number' && v >= 0);
      const load = typeof node.stats?.cpu?.lavalinkLoad === 'number' ? node.stats.cpu.lavalinkLoad : null;
      return {
        id: node.id,
        connected: node.connected,
        players: players.length,
        pingMs: pings.length ? Math.round(Math.min(...pings)) : null,
        penalty: load
      };
    });
  }

  /** Utility used by the engine to build a normalised queue snapshot from the live node. */
  queueSnapshot(guildId: string): NormalizedTrack[] {
    const player = this.manager.getPlayer(guildId);
    if (!player) return [];
    return player.queue.tracks.map((track) => {
      const raw = track as unknown as LavalinkTrack;
      const requester = (raw.userData?.requester as NormalizedTrack['requester']) ?? null;
      return normalizeTrack(raw, requester);
    });
  }

  trackKeyOf(track: Track | UnresolvedTrack): string {
    const raw = track as unknown as LavalinkTrack;
    return trackKey(raw.info);
  }
}
