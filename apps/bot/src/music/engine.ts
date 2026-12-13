import {
  computeAntiClipPreamp,
  defaultFilterConfig,
  findDuplicate,
  hasActiveProcessing,
  presetToFilterConfig,
  getPreset,
  type FilterConfig,
  type NormalizedTrack,
  type PlayerSnapshot,
  type PlayerStatus,
  type RepeatModeValue,
  type RequesterInfo
} from '@melo/shared';
import type { PlaylistsRepository } from '@melo/db';
import type { AudioGateway, ResolvedTrack } from './gateway.js';

/**
 * MELO music engine.
 *
 * Owns per-guild session state (filters, autoplay, DJ mode, previous stack,
 * voting) and coordinates the audio gateway, the database and the realtime
 * layer. Dependency-injected so the entire engine is unit-testable.
 */

export interface Collector {
  saveHistory(entry: {
    guildId: string;
    track: NormalizedTrack;
    playedMs: number;
    completed: boolean;
  }): Promise<void>;
  saveSession(guildId: string, state: SessionPersistState): Promise<void>;
  loadSession(guildId: string): Promise<SessionPersistState | null>;
  addAutoplayHistory(userId: string, title: string, author: string): void;
  searchRelated(track: NormalizedTrack, requester: RequesterInfo): Promise<ResolvedTrack[]>;
}

export interface SessionPersistState {
  encodedTracks: Array<{ encoded: string | null; requesterId: string | null; requesterName: string | null }>;
  currentEncoded: string | null;
  currentPositionMs: number;
  volume: number;
  repeat: RepeatModeValue;
  autoplay: boolean;
  djMode: boolean;
  filters: FilterConfig;
  voiceChannelId: string;
  textChannelId: string | null;
  startedAt: number;
}

export interface GuildSession {
  guildId: string;
  guildName: string;
  guildIconUrl: string | null;
  voiceChannelId: string | null;
  voiceChannelName: string | null;
  textChannelId: string | null;
  status: PlayerStatus;
  repeat: RepeatModeValue;
  autoplay: boolean;
  djMode: boolean;
  filters: FilterConfig;
  previousStack: Array<{ track: NormalizedTrack; positionMs: number }>;
  trackStartedAt: number;
  currentTrack: NormalizedTrack | null;
  listeners: string[];
  skipVotes: Set<string>;
  lastKnownVolume: number;
  lastUpdate: number;
  /** normalised queue mirror — authoritative view used by snapshots + controls */
  queueMirror: NormalizedTrack[];
}

export interface EngineDeps {
  gateway: AudioGateway;
  collector: Collector;
  playlists?: PlaylistsRepository | null;
  limits: { maxQueueSize: number; maxVolume: number; defaultVolume: number };
  defaultSearchSource?: string;
  now?: () => number;
  onSnapshot?: (snapshot: PlayerSnapshot) => void;
}

export interface PlayResult {
  added: ResolvedTrack[];
  playlistName?: string | null;
  duplicateOf?: number;
  fairQueueNotice?: string;
  startedNow: boolean;
}

const PRUNE_AFTER_MS = 90 * 1000;

export class MusicEngine {
  private readonly sessions = new Map<string, GuildSession>();

  private readonly now: () => number;

  constructor(private readonly deps: EngineDeps) {
    this.now = deps.now ?? Date.now;
  }

  // ── Session lifecycle ────────────────────────────────────────────────

  ensureSession(input: {
    guildId: string;
    guildName: string;
    guildIconUrl?: string | null;
    voiceChannelId?: string | null;
    voiceChannelName?: string | null;
    textChannelId?: string | null;
  }): GuildSession {
    const existing = this.sessions.get(input.guildId);
    if (existing) {
      if (input.voiceChannelId) existing.voiceChannelId = input.voiceChannelId;
      if (input.voiceChannelName) existing.voiceChannelName = input.voiceChannelName;
      if (input.textChannelId) existing.textChannelId = input.textChannelId;
      existing.guildName = input.guildName;
      existing.guildIconUrl = input.guildIconUrl ?? existing.guildIconUrl;
      return existing;
    }
    const session: GuildSession = {
      guildId: input.guildId,
      guildName: input.guildName,
      guildIconUrl: input.guildIconUrl ?? null,
      voiceChannelId: input.voiceChannelId ?? null,
      voiceChannelName: input.voiceChannelName ?? null,
      textChannelId: input.textChannelId ?? null,
      status: 'loading',
      repeat: 'off',
      autoplay: false,
      djMode: false,
      filters: defaultFilterConfig(),
      previousStack: [],
      trackStartedAt: this.now(),
      currentTrack: null,
      listeners: [],
      skipVotes: new Set(),
      lastKnownVolume: this.deps.limits.defaultVolume,
      lastUpdate: this.now(),
      queueMirror: []
    };
    this.sessions.set(input.guildId, session);
    return session;
  }

  getSession(guildId: string): GuildSession | undefined {
    return this.sessions.get(guildId);
  }

  listSessions(): GuildSession[] {
    return [...this.sessions.values()];
  }

  async destroySession(guildId: string): Promise<void> {
    this.sessions.delete(guildId);
    await this.deps.gateway.leave(guildId).catch(() => undefined);
    await this.deps.collector.saveSession(guildId, null as unknown as SessionPersistState).catch(() => undefined);
  }

  setListeners(guildId: string, members: string[]): void {
    const session = this.sessions.get(guildId);
    if (!session) return;
    session.listeners = members;
    this.emit(guildId);
  }

  // ── Joining ──────────────────────────────────────────────────────────

  async join(input: {
    guildId: string;
    guildName: string;
    guildIconUrl?: string | null;
    voiceChannelId: string;
    voiceChannelName?: string | null;
    textChannelId?: string | null;
  }): Promise<GuildSession> {
    const session = this.ensureSession(input);
    await this.deps.gateway.join({
      guildId: input.guildId,
      voiceChannelId: input.voiceChannelId,
      textChannelId: input.textChannelId ?? null
    });
    session.status = session.currentTrack ? session.status : 'idle';
    // restore user's default volume from session memory
    await this.deps.gateway.setVolume(input.guildId, session.lastKnownVolume).catch(() => undefined);
    this.emit(input.guildId);
    return session;
  }

  // ── Playback queries ─────────────────────────────────────────────────

  async resolve(query: string, requester: RequesterInfo): Promise<{ tracks: ResolvedTrack[]; playlistName?: string | null }> {
    const outcome = await this.deps.gateway.search(query, { id: requester.id, username: requester.username });
    return { tracks: outcome.tracks, playlistName: outcome.playlistName };
  }

  async play(input: {
    guildId: string;
    guildName: string;
    guildIconUrl?: string | null;
    voiceChannelId: string;
    voiceChannelName?: string | null;
    textChannelId?: string | null;
    requester: RequesterInfo;
    query: string;
    next?: boolean;
    skipDuplicateCheck?: boolean;
  }): Promise<PlayResult> {
    const session = this.ensureSession(input);
    if (!session.voiceChannelId || session.voiceChannelId !== input.voiceChannelId) {
      await this.join(input);
    } else {
      // idempotent: creates the player if the bot was restarted, no-ops otherwise
      await this.deps.gateway.join({
        guildId: input.guildId,
        voiceChannelId: input.voiceChannelId,
        textChannelId: input.textChannelId ?? null
      });
    }
    session.status = 'loading';
    this.emit(input.guildId);

    const { tracks, playlistName } = await this.resolve(input.query, input.requester);
    if (!tracks.length) {
      session.status = session.currentTrack ? 'paused' : 'idle';
      throw new Error('NO_MATCHES');
    }
    const available = await this.deps.gateway.queueLength(input.guildId);
    // the limit counts the whole session: current track + upcoming
    const queueSize = available + (session.currentTrack ? 1 : 0);
    const room = this.deps.limits.maxQueueSize - queueSize;
    if (room <= 0) {
      session.status = 'playing';
      this.emit(input.guildId);
      throw new Error('QUEUE_FULL');
    }
    let toAdd = tracks.slice(0, room);

    // duplicate detection (first track only, when user didn't force it)
    if (!input.skipDuplicateCheck && toAdd[0]) {
      const queueSnapshot = await this.queueTracks(input.guildId);
      const dup = findDuplicate(queueSnapshot, session.currentTrack, this.keyOf(toAdd[0]));
      if (dup >= 0) {
        session.status = session.currentTrack ? 'playing' : 'idle';
        this.emit(input.guildId);
        return { added: [], playlistName, duplicateOf: dup, startedNow: false };
      }
    }

    if (input.next) {
      toAdd = toAdd.slice(0, 1);
    }

    const startedNow = !session.currentTrack && !(await this.deps.gateway.isPlaying(input.guildId));
    if (startedNow) {
      const [first, ...rest] = toAdd;
      await this.deps.gateway.playNow(input.guildId, first!, { requester: input.requester });
      if (rest.length) await this.deps.gateway.addTracks(input.guildId, rest, { requester: input.requester });
      session.currentTrack = this.toNormalized(first!, input.requester);
      session.queueMirror.push(...rest.map((t) => this.toNormalized(t, input.requester)));
      session.trackStartedAt = this.now();
      session.status = 'playing';
    } else if (input.next) {
      await this.deps.gateway.addTracks(input.guildId, toAdd, { index: 0, requester: input.requester });
      session.queueMirror.unshift(...toAdd.map((t) => this.toNormalized(t, input.requester)));
      session.status = session.currentTrack ? 'playing' : 'idle';
    } else {
      await this.deps.gateway.addTracks(input.guildId, toAdd, { requester: input.requester });
      session.queueMirror.push(...toAdd.map((t) => this.toNormalized(t, input.requester)));
      session.status = session.currentTrack ? 'playing' : 'idle';
    }

    await this.deps.gateway.setVolume(input.guildId, session.lastKnownVolume).catch(() => undefined);
    if (hasActiveProcessing(session.filters)) {
      await this.deps.gateway.setFilters(input.guildId, session.filters).catch(() => undefined);
    }
    this.emit(input.guildId);
    return { added: toAdd, playlistName, startedNow };
  }

  async playResolved(input: {
    guildId: string;
    requester: RequesterInfo;
    tracks: NormalizedTrack[];
    voiceChannelId: string;
    guildName: string;
    guildIconUrl?: string | null;
    textChannelId?: string | null;
    shuffle?: boolean;
  }): Promise<{ queued: number; startedNow: boolean }> {
    const session = this.ensureSession(input);
    if (!session.voiceChannelId) await this.join(input);
    const room = Math.max(0, this.deps.limits.maxQueueSize - (await this.deps.gateway.queueLength(input.guildId)));
    if (room <= 0) throw new Error('QUEUE_FULL');
    let tracks = input.tracks.slice(0, room);
    if (input.shuffle) {
      tracks = [...tracks];
      for (let i = tracks.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [tracks[i], tracks[j]] = [tracks[j]!, tracks[i]!];
      }
    }
    if (!tracks.length) throw new Error('NO_MATCHES');
    const resolved: ResolvedTrack[] = tracks.map((t) => ({
      encoded: t.encoded,
      info: t.info
    }));
    const startedNow = !session.currentTrack && !(await this.deps.gateway.isPlaying(input.guildId));
    if (startedNow) {
      const [first, ...rest] = resolved;
      await this.deps.gateway.playNow(input.guildId, first!, { requester: input.requester });
      if (rest.length) await this.deps.gateway.addTracks(input.guildId, rest, { requester: input.requester });
      session.currentTrack = { ...tracks[0]!, requester: input.requester };
      session.queueMirror.push(...tracks.slice(1));
      session.trackStartedAt = this.now();
      session.status = 'playing';
    } else {
      await this.deps.gateway.addTracks(input.guildId, resolved, { requester: input.requester });
      session.queueMirror.push(...tracks);
      session.status = session.currentTrack ? 'playing' : 'idle';
    }
    this.emit(input.guildId);
    return { queued: tracks.length, startedNow };
  }

  // ── Transport controls ───────────────────────────────────────────────

  async pause(guildId: string): Promise<boolean> {
    const session = this.sessions.get(guildId);
    const paused = await this.deps.gateway.pause(guildId);
    if (paused && session) {
      session.status = 'paused';
      this.emit(guildId);
    }
    return paused;
  }

  async resume(guildId: string): Promise<boolean> {
    const session = this.sessions.get(guildId);
    const resumed = await this.deps.gateway.resume(guildId);
    if (resumed && session) {
      session.status = 'playing';
      session.trackStartedAt = this.now() - (await this.deps.gateway.getPosition(guildId));
      this.emit(guildId);
    }
    return resumed;
  }

  async seek(guildId: string, positionMs: number): Promise<number> {
    const session = this.sessions.get(guildId);
    const max = session?.currentTrack?.info.durationMs ?? 0;
    const target = Math.max(0, Math.min(positionMs, max > 0 ? max - 1000 : positionMs));
    await this.deps.gateway.seek(guildId, target);
    if (session) session.trackStartedAt = this.now() - target;
    this.emit(guildId);
    return target;
  }

  async skip(guildId: string): Promise<boolean> {
    const session = this.sessions.get(guildId);
    const current = session?.currentTrack ?? (await this.deps.gateway.currentTrack(guildId));
    if (current && session) {
      const position = await this.deps.gateway.getPosition(guildId);
      await this.recordTrackFinished(guildId, current, position, false);
      session.previousStack.push({ track: current, positionMs: position });
      if (session.previousStack.length > 10) session.previousStack.shift();
    }
    const skipped = await this.deps.gateway.skip(guildId);
    if (session) {
      session.skipVotes.clear();
      const next = session.queueMirror.shift() ?? (await this.deps.gateway.currentTrack(guildId));
      session.currentTrack = next;
      session.trackStartedAt = this.now();
      session.status = next ? 'playing' : 'idle';
    }
    this.emit(guildId);
    return skipped;
  }

  async previous(guildId: string): Promise<NormalizedTrack | null> {
    const session = this.sessions.get(guildId);
    if (!session) return null;
    const previous = session.previousStack.pop();
    if (!previous) return null;
    // current track goes back to the front of the queue
    if (session.currentTrack) {
      const currentResolved: ResolvedTrack = { encoded: session.currentTrack.encoded, info: session.currentTrack.info };
      await this.deps.gateway.addTracks(guildId, [currentResolved], { index: 0, requester: session.currentTrack.requester ?? { id: '0', username: 'MELO' } });
      session.queueMirror.unshift(session.currentTrack);
    }
    const resolved: ResolvedTrack = { encoded: previous.track.encoded, info: previous.track.info };
    const startMs = Math.max(0, previous.positionMs);
    await this.deps.gateway.playNow(guildId, resolved, { startMs, requester: previous.track.requester ?? { id: '0', username: 'MELO' } });
    session.currentTrack = previous.track;
    session.trackStartedAt = this.now() - startMs;
    session.status = 'playing';
    this.emit(guildId);
    return previous.track;
  }

  async stop(guildId: string): Promise<void> {
    const session = this.sessions.get(guildId);
    if (session?.currentTrack) {
      const position = await this.deps.gateway.getPosition(guildId);
      await this.recordTrackFinished(guildId, session.currentTrack, position, false);
    }
    await this.deps.gateway.stop(guildId, { clearQueue: false });
    if (session) {
      session.status = 'idle';
      session.currentTrack = null;
      session.previousStack = [];
      session.queueMirror = [];
    }
    this.emit(guildId);
  }

  async setVolume(guildId: string, volume: number): Promise<number> {
    const clamped = Math.max(0, Math.min(this.deps.limits.maxVolume, Math.round(volume)));
    await this.deps.gateway.setVolume(guildId, clamped);
    const session = this.sessions.get(guildId);
    if (session) {
      session.lastKnownVolume = clamped;
      this.emit(guildId);
    }
    return clamped;
  }

  async setRepeat(guildId: string, mode: RepeatModeValue): Promise<RepeatModeValue> {
    await this.deps.gateway.setRepeat(guildId, mode);
    const session = this.sessions.get(guildId);
    if (session) {
      session.repeat = mode;
      this.emit(guildId);
    }
    return mode;
  }

  async toggleAutoplay(guildId: string, value?: boolean): Promise<boolean> {
    const session = this.sessions.get(guildId);
    if (!session) throw new Error('NO_SESSION');
    session.autoplay = value ?? !session.autoplay;
    this.emit(guildId);
    return session.autoplay;
  }

  async toggleDjMode(guildId: string, value?: boolean): Promise<boolean> {
    const session = this.sessions.get(guildId);
    if (!session) throw new Error('NO_SESSION');
    session.djMode = value ?? !session.djMode;
    this.emit(guildId);
    return session.djMode;
  }

  async shuffle(guildId: string): Promise<number> {
    const count = await this.deps.gateway.shuffle(guildId);
    const session = this.sessions.get(guildId);
    if (session) {
      const mirror = session.queueMirror;
      for (let i = mirror.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [mirror[i], mirror[j]] = [mirror[j]!, mirror[i]!];
      }
    }
    this.emit(guildId);
    return count;
  }

  async removeFromQueue(guildId: string, index: number): Promise<NormalizedTrack | null> {
    const removed = await this.deps.gateway.removeTrack(guildId, index);
    const session = this.sessions.get(guildId);
    let result = removed;
    if (session) {
      const [mirrorRemoved] = session.queueMirror.splice(index, 1);
      result = removed ?? mirrorRemoved ?? null;
    }
    this.emit(guildId);
    return result;
  }

  async moveInQueue(guildId: string, from: number, to: number): Promise<boolean> {
    const moved = await this.deps.gateway.moveTrack(guildId, from, to);
    const session = this.sessions.get(guildId);
    if (moved && session) {
      const target = Math.max(0, Math.min(to, session.queueMirror.length - 1));
      const [item] = session.queueMirror.splice(from, 1);
      if (item) session.queueMirror.splice(target, 0, item);
    }
    this.emit(guildId);
    return moved;
  }

  async jumpTo(guildId: string, index: number): Promise<boolean> {
    const session = this.sessions.get(guildId);
    if (session?.currentTrack) {
      const position = await this.deps.gateway.getPosition(guildId);
      await this.recordTrackFinished(guildId, session.currentTrack, position, false);
    }
    const jumped = await this.deps.gateway.skip(guildId, index);
    if (session && jumped) {
      const target = session.queueMirror.splice(0, index + 1);
      const chosen = target[index];
      session.currentTrack = chosen ? { ...chosen, requester: chosen.requester } : await this.deps.gateway.currentTrack(guildId);
      session.trackStartedAt = this.now();
      session.status = session.currentTrack ? 'playing' : 'idle';
    }
    this.emit(guildId);
    return jumped;
  }

  async clearQueue(guildId: string): Promise<number> {
    const count = await this.deps.gateway.clearQueue(guildId);
    const session = this.sessions.get(guildId);
    if (session) session.queueMirror = [];
    this.emit(guildId);
    return count;
  }

  // ── Filters ──────────────────────────────────────────────────────────

  async applyFilters(guildId: string, config: FilterConfig): Promise<FilterConfig> {
    const session = this.sessions.get(guildId);
    if (!session) throw new Error('NO_SESSION');
    const normalized: FilterConfig = {
      ...config,
      preamp: config.preamp || computeAntiClipPreamp(config.bands, config.effects)
    };
    await this.deps.gateway.setFilters(guildId, normalized);
    session.filters = normalized;
    this.emit(guildId);
    return normalized;
  }

  async applyPreset(guildId: string, presetId: string): Promise<FilterConfig> {
    const preset = getPreset(presetId);
    if (!preset) throw new Error('PRESET_NOT_FOUND');
    return this.applyFilters(guildId, presetToFilterConfig(preset));
  }

  async resetFilters(guildId: string): Promise<void> {
    const session = this.sessions.get(guildId);
    if (!session) throw new Error('NO_SESSION');
    await this.deps.gateway.setFilters(guildId, defaultFilterConfig());
    session.filters = defaultFilterConfig();
    this.emit(guildId);
  }

  // ── Queue inspection ─────────────────────────────────────────────────

  /**
   * Normalised queue view. The mirror is updated by every engine mutation, so
   * requesters are always preserved (Lavalink userData round-trips are
   * unreliable for some plugins).
   */
  async queueTracks(guildId: string): Promise<NormalizedTrack[]> {
    const session = this.sessions.get(guildId);
    if (session) return [...session.queueMirror];
    const gateway = this.deps.gateway as AudioGateway & { queueSnapshot?: (guildId: string) => NormalizedTrack[] };
    if (typeof gateway.queueSnapshot === 'function') return gateway.queueSnapshot(guildId);
    return [];
  }

  async position(guildId: string): Promise<number> {
    return this.deps.gateway.getPosition(guildId);
  }

  // ── Snapshot / realtime ──────────────────────────────────────────────

  /** Register/replace the realtime snapshot consumer (bridge WebSocket). */
  setSnapshotListener(listener: ((snapshot: PlayerSnapshot) => void) | undefined): void {
    this.deps.onSnapshot = listener;
  }

  /**
   * Subscribe to every snapshot change (player panel, presence, bridge…).
   * Returns an unsubscribe function. Unlike `setSnapshotListener` this does not
   * replace other consumers, so the Discord panel can coexist with the bridge.
   */
  subscribe(listener: (snapshot: PlayerSnapshot) => void): () => void {
    this.deps.onSnapshot = listener;
    return () => {
      if (this.deps.onSnapshot === listener) this.deps.onSnapshot = undefined;
    };
  }

  async snapshot(guildId: string): Promise<PlayerSnapshot | null> {
    const session = this.sessions.get(guildId);
    if (!session) return null;
    const [queue, position, current, paused, playing] = await Promise.all([
      this.queueTracks(guildId),
      this.deps.gateway.getPosition(guildId),
      this.deps.gateway.currentTrack(guildId),
      this.deps.gateway.isPaused(guildId),
      this.deps.gateway.isPlaying(guildId)
    ]);
    if (current && (!session.currentTrack || current.key !== session.currentTrack.key)) {
      session.currentTrack = current;
      session.trackStartedAt = this.now() - position;
      session.skipVotes.clear();
    }
    if (!current && !playing) session.currentTrack = null;
    const status: PlayerStatus = playing ? (paused ? 'paused' : 'playing') : session.status === 'loading' ? 'loading' : 'idle';
    session.status = status;
    session.lastUpdate = this.now();
    return {
      guildId,
      guildName: session.guildName,
      guildIconUrl: session.guildIconUrl,
      voiceChannelId: session.voiceChannelId,
      voiceChannelName: session.voiceChannelName,
      textChannelId: session.textChannelId,
      status,
      paused,
      current: session.currentTrack,
      positionMs: position,
      durationMs: session.currentTrack?.info.durationMs ?? 0,
      volume: session.lastKnownVolume,
      repeat: session.repeat,
      autoplay: session.autoplay,
      djMode: session.djMode,
      queue,
      history: session.previousStack.map((p) => p.track),
      filters: session.filters,
      listenerCount: session.listeners.length,
      botLatencyMs: null,
      lavalinkLatencyMs: null,
      nodeName: null,
      updatedAt: this.now()
    };
  }

  private emit(guildId: string): void {
    if (!this.deps.onSnapshot) return;
    void this.snapshot(guildId)
      .then((snapshot) => {
        if (snapshot) this.deps.onSnapshot?.(snapshot);
      })
      .catch(() => undefined);
  }

  private async recordTrackFinished(guildId: string, track: NormalizedTrack, playedMs: number, completed: boolean): Promise<void> {
    await this.deps.collector.saveHistory({ guildId, track, playedMs, completed }).catch(() => undefined);
    if (track.requester?.id) this.deps.collector.addAutoplayHistory(track.requester.id, track.info.title, track.info.author);
  }

  // ── Autoplay / track end ─────────────────────────────────────────────

  /**
   * Called by the player on track end. Decides between repeat/queue replay,
   * autoplay recommendation, or stopping. Returns what happened for logging.
   */
  async handleTrackEnd(guildId: string, reason: 'finished' | 'skipped' | 'error'): Promise<'repeated' | 'autoplayed' | 'stopped' | 'idle'> {
    const session = this.sessions.get(guildId);
    if (!session) return 'idle';
    const current = session.currentTrack ?? (await this.deps.gateway.currentTrack(guildId));
    if (current) {
      const duration = current.info.durationMs || (await this.deps.gateway.getPosition(guildId));
      const position = reason === 'finished' ? duration : await this.deps.gateway.getPosition(guildId);
      const completed = reason === 'finished' && duration > 0 && position >= duration - 3000;
      if (session.previousStack.at(-1)?.track.key !== current.key) {
        session.previousStack.push({ track: current, positionMs: reason === 'finished' ? 0 : position });
        if (session.previousStack.length > 10) session.previousStack.shift();
      }
      await this.recordTrackFinished(guildId, current, position, completed);
    }

    if (session.repeat === 'track' && current) {
      await this.deps.gateway.playNow(guildId, { encoded: current.encoded, info: current.info }, { requester: current.requester ?? undefined });
      session.trackStartedAt = this.now();
      session.status = 'playing';
      this.emit(guildId);
      return 'repeated';
    }

    const hasNext = (await this.deps.gateway.queueLength(guildId)) > 0;
    const upcoming = (session.queueMirror[0] as NormalizedTrack | undefined) ?? (hasNext ? await this.deps.gateway.currentTrack(guildId) : null);
    if (upcoming && upcoming.key !== current?.key) {
      session.currentTrack = upcoming;
      if (session.queueMirror[0]?.key === upcoming.key) session.queueMirror.shift();
      session.trackStartedAt = this.now();
      session.status = 'playing';
      session.skipVotes.clear();
      this.emit(guildId);
      return 'stopped';
    }

    if (hasNext) {
      session.status = 'playing';
      this.emit(guildId);
      return 'stopped';
    }

    if (session.repeat === 'queue' && session.previousStack.length > 1) {
      const replay = session.previousStack.filter((p) => p.track.key !== current?.key).map((p) => p.track);
      if (replay.length) {
        await this.deps.gateway.addTracks(
          guildId,
          replay.slice(1).map((t) => ({ encoded: t.encoded, info: t.info })),
          { requester: replay[0]!.requester ?? { id: '0', username: 'MELO' } }
        );
        session.queueMirror.push(...replay.slice(1));
        await this.deps.gateway.playNow(guildId, { encoded: replay[0]!.encoded, info: replay[0]!.info }, { requester: replay[0]!.requester ?? undefined });
        session.currentTrack = replay[0]!;
        session.trackStartedAt = this.now();
        session.status = 'playing';
        this.emit(guildId);
        return 'repeated';
      }
    }

    if (session.autoplay && (current || session.previousStack.at(-1))) {
      const seed = current ?? session.previousStack.at(-1)!.track;
      const requester = seed.requester ?? { id: '0', username: 'MELO' };
      try {
        const related = await this.deps.collector.searchRelated(seed, requester);
        const fresh = related.filter((t) => !session.previousStack.some((p) => p.track.info.identifier === t.info.identifier));
        if (fresh.length) {
          const pick = fresh[0]!;
          await this.deps.gateway.playNow(guildId, pick, { requester });
          session.currentTrack = this.toNormalized(pick, requester);
          session.trackStartedAt = this.now();
          session.status = 'playing';
          this.emit(guildId);
          return 'autoplayed';
        }
      } catch {
        // fall through to stop
      }
    }

    session.currentTrack = null;
    session.status = 'idle';
    await this.deps.gateway.stop(guildId, { clearQueue: false }).catch(() => undefined);
    this.emit(guildId);
    return 'stopped';
  }

  // ── Vote skip ────────────────────────────────────────────────────────

  castSkipVote(guildId: string, userId: string): { votes: number; required: number; passed: boolean } {
    const session = this.sessions.get(guildId);
    const listeners = Math.max(1, session?.listeners.length ?? 1);
    const required = Math.max(1, Math.ceil(listeners * 0.5));
    if (!session) return { votes: 0, required, passed: false };
    session.skipVotes.add(userId);
    const votes = session.skipVotes.size;
    return { votes, required, passed: votes >= required };
  }

  // ── Session persistence ──────────────────────────────────────────────

  async persistSession(guildId: string): Promise<void> {
    const session = this.sessions.get(guildId);
    if (!session) return;
    if (!session.currentTrack && !session.voiceChannelId) return;
    const position = await this.deps.gateway.getPosition(guildId).catch(() => 0);
    const queue = await this.queueTracks(guildId);
    const state: SessionPersistState = {
      encodedTracks: queue.map((t) => ({ encoded: t.encoded, requesterId: t.requester?.id ?? null, requesterName: t.requester?.username ?? null })),
      currentEncoded: session.currentTrack ? JSON.stringify(session.currentTrack) : null,
      currentPositionMs: position,
      volume: session.lastKnownVolume,
      repeat: session.repeat,
      autoplay: session.autoplay,
      djMode: session.djMode,
      filters: session.filters,
      voiceChannelId: session.voiceChannelId ?? '',
      textChannelId: session.textChannelId,
      startedAt: this.now()
    };
    await this.deps.collector.saveSession(guildId, state);
  }

  /** Restore a persisted session after a restart (only if the voice channel still exists). */
  async restoreSession(guildId: string, voiceChannelExists: (channelId: string) => Promise<boolean>): Promise<boolean> {
    const state = await this.deps.collector.loadSession(guildId).catch(() => null);
    if (!state || !state.voiceChannelId) return false;
    if (!(await voiceChannelExists(state.voiceChannelId))) return false;
    const session = this.ensureSession({ guildId, guildName: '', guildIconUrl: null, voiceChannelId: state.voiceChannelId, textChannelId: state.textChannelId });
    session.filters = state.filters ?? defaultFilterConfig();
    session.repeat = state.repeat ?? 'off';
    session.autoplay = state.autoplay ?? false;
    session.djMode = state.djMode ?? false;
    session.lastKnownVolume = state.volume ?? this.deps.limits.defaultVolume;
    try {
      await this.deps.gateway.join({ guildId, voiceChannelId: state.voiceChannelId, textChannelId: state.textChannelId ?? null });
      if (state.currentEncoded) {
        const track = JSON.parse(state.currentEncoded) as NormalizedTrack;
        await this.deps.gateway.playNow(guildId, { encoded: track.encoded, info: track.info }, { startMs: state.currentPositionMs, requester: track.requester ?? undefined });
        session.currentTrack = track;
        session.trackStartedAt = this.now() - state.currentPositionMs;
      }
      const restoredTracks = (state.encodedTracks ?? []).filter((t) => t.encoded);
      if (restoredTracks.length) {
        await this.deps.gateway.addTracks(
          guildId,
          restoredTracks.map((t) => ({
            encoded: t.encoded,
            info: { identifier: 'restored', title: 'Restored track', author: 'MELO', durationMs: 0 }
          })),
          { requester: { id: '0', username: 'MELO' } }
        );
        session.queueMirror.push(
          ...restoredTracks.map((t) => ({
            encoded: t.encoded,
            info: { identifier: 'restored', title: 'Restored track', author: 'MELO', durationMs: 0 },
            requester: t.requesterId ? { id: t.requesterId, username: t.requesterName ?? 'MELO' } : null,
            key: `restored:${t.encoded?.slice(0, 12) ?? 'x'}`
          }))
        );
      }
      await this.deps.gateway.setVolume(guildId, session.lastKnownVolume);
      if (hasActiveProcessing(session.filters)) await this.deps.gateway.setFilters(guildId, session.filters);
      session.status = session.currentTrack ? 'playing' : 'idle';
      this.emit(guildId);
      return true;
    } catch {
      this.sessions.delete(guildId);
      return false;
    }
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  private toNormalized(track: ResolvedTrack, requester: RequesterInfo): NormalizedTrack {
    return {
      encoded: track.encoded,
      info: {
        identifier: track.info.identifier,
        title: track.info.title,
        author: track.info.author,
        durationMs: track.info.durationMs,
        uri: track.info.uri ?? null,
        artworkUrl: track.info.artworkUrl ?? null,
        albumName: track.info.albumName ?? null,
        sourceName: track.info.sourceName ?? null,
        isStream: track.info.isStream ?? false
      },
      requester,
      key: `${track.info.sourceName ?? 'unknown'}:${track.info.identifier}`,
      addedAt: this.now()
    };
  }

  private keyOf(track: ResolvedTrack): string {
    return `${track.info.sourceName ?? 'unknown'}:${track.info.identifier}`;
  }
}
