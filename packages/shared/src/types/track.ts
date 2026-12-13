/** Normalised, transport-safe track model shared by bot + dashboard. */

export type TrackSource = 'youtube' | 'youtubemusic' | 'soundcloud' | 'spotify' | 'http' | 'attachment' | 'bandcamp' | 'twitch' | 'other';

export interface RequesterInfo {
  id: string;
  username: string;
  avatarUrl?: string | null;
  /** true when the request originated from the dashboard */
  viaDashboard?: boolean;
}

export interface TrackInfo {
  /** Lavalink identifier (video id, spotify id, etc.) */
  identifier: string;
  title: string;
  author: string;
  /** 0 or negative = unknown / live */
  durationMs: number;
  uri?: string | null;
  artworkUrl?: string | null;
  albumName?: string | null;
  isrc?: string | null;
  sourceName?: string | null;
  isStream?: boolean;
  /** provider specific extras (spotify preview, soundcloud permalink…) */
  extras?: Record<string, string | number | boolean | null>;
}

export interface NormalizedTrack {
  /** Lavalink encoded track string; null for unresolved metadata-only entries. */
  encoded: string | null;
  info: TrackInfo;
  requester: RequesterInfo | null;
  /** Stable identity used for dedupe + history: source:identifier or uri hash. */
  key: string;
  /** epoch ms when it entered the queue */
  addedAt?: number;
}

export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'recovering' | 'stopped';

export type RepeatModeValue = 'off' | 'track' | 'queue';

export interface AudioEffectState {
  /** 0 = off, otherwise normalised strength 0..1 */
  bassBoost: number;
  trebleBoost: number;
  karaoke: boolean;
  nightcore: boolean;
  vaporwave: boolean;
  timescale: { speed: number; pitch: number; rate: number } | null;
  tremolo: { frequency: number; depth: number } | null;
  vibrato: { frequency: number; depth: number } | null;
  rotation: { rotationHz: number } | null;
  lowPass: { smoothing: number } | null;
  channelMix: { leftToLeft: number; leftToRight: number; rightToLeft: number; rightToRight: number } | null;
  distortion: {
    sinOffset: number;
    sinScale: number;
    cosOffset: number;
    cosScale: number;
    tanOffset: number;
    tanScale: number;
    offset: number;
    scale: number;
  } | null;
}

export interface FilterConfig {
  enabled: boolean;
  /** 15 values in dB, -12..12, ordered from 25 Hz to 16 kHz */
  bands: number[];
  effects: AudioEffectState;
  /** 0.5..2.0 output trim used as an anti-clipping preamp */
  preamp: number;
  presetId?: string | null;
}

export interface PlayerSnapshot {
  guildId: string;
  guildName: string;
  guildIconUrl: string | null;
  voiceChannelId: string | null;
  voiceChannelName: string | null;
  textChannelId: string | null;
  status: PlayerStatus;
  paused: boolean;
  current: NormalizedTrack | null;
  positionMs: number;
  durationMs: number;
  volume: number;
  repeat: RepeatModeValue;
  autoplay: boolean;
  djMode: boolean;
  queue: NormalizedTrack[];
  history: NormalizedTrack[];
  filters: FilterConfig;
  listenerCount: number;
  botLatencyMs: number | null;
  lavalinkLatencyMs: number | null;
  nodeName: string | null;
  updatedAt: number;
}

export interface GuildSessionSummary {
  guildId: string;
  guildName: string;
  guildIconUrl: string | null;
  voiceChannelId: string | null;
  voiceChannelName: string | null;
  status: PlayerStatus;
  paused: boolean;
  track: NormalizedTrack | null;
  positionMs: number;
  durationMs: number;
  queueSize: number;
  listenerCount: number;
  updatedAt: number;
}

export function trackDuration(track: NormalizedTrack | null | undefined): number {
  if (!track) return 0;
  return Number.isFinite(track.info.durationMs) && track.info.durationMs > 0 ? track.info.durationMs : 0;
}

export function trackKey(info: Pick<TrackInfo, 'identifier' | 'uri' | 'sourceName'>): string {
  const source = info.sourceName ?? 'unknown';
  const id = info.identifier || info.uri || 'unknown';
  return `${source}:${id}`;
}

/** Same identity rule as trackKey, for lightweight provider results. */
export function trackKeyFromParts(info: { identifier?: string | null; uri?: string | null; sourceName?: string | null }): string {
  const source = info.sourceName ?? 'unknown';
  const id = info.identifier || info.uri || 'unknown';
  return `${source}:${id}`;
}

export function isLongTrack(track: NormalizedTrack, thresholdMs = 20 * 60_000): boolean {
  return trackDuration(track) > thresholdMs;
}

/** Compute remaining ms without ever going negative. */
export function remainingMs(snapshot: Pick<PlayerSnapshot, 'positionMs' | 'durationMs'>): number {
  if (!snapshot.durationMs) return 0;
  return Math.max(0, snapshot.durationMs - snapshot.positionMs);
}
