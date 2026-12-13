import type { PlayerSnapshot } from './types/track.js';

/**
 * MELO Bridge protocol.
 *
 * The dashboard never talks to Lavalink or Discord directly. It asks the bot
 * process for state and actions over an authenticated internal RPC (`/bridge`
 * authenticated with HMAC), and streams state to browsers over WebSockets.
 * These types are the single contract used by both sides.
 */

export const BRIDGE_PATHS = {
  health: '/health',
  guilds: '/bridge/guilds',
  session: '/bridge/session',
  control: '/bridge/control',
  search: '/bridge/search',
  voiceStatus: '/bridge/voice-status',
  presence: '/bridge/presence',
  ws: '/ws'
} as const;

export interface BridgeRequestMeta {
  requestId: string;
  issuedAt: number;
}

export type ControlAction =
  | 'play-query'
  | 'play-tracks'
  | 'pause'
  | 'resume'
  | 'skip'
  | 'previous'
  | 'stop'
  | 'seek'
  | 'volume'
  | 'repeat'
  | 'shuffle'
  | 'clear-queue'
  | 'remove-track'
  | 'move-track'
  | 'jump-track'
  | 'autoplay'
  | 'dj-mode'
  | 'join'
  | 'leave'
  | 'apply-filters'
  | 'save-queue'
  | 'restore-queue';

export interface BridgeControlPayload {
  guildId: string;
  action: ControlAction;
  /** opaque per-action params validated by the bot with zod */
  params?: Record<string, unknown>;
  /** acting dashboard user (Discord id) — used for permissions + requesters */
  actorId: string;
}

export interface BridgeControlResult {
  ok: boolean;
  message: string;
  snapshot?: PlayerSnapshot | null;
  data?: Record<string, unknown>;
}

export interface BridgeSessionRequest {
  guildId: string;
  userId: string;
}

export interface BridgeGuildSummary {
  id: string;
  name: string;
  iconUrl: string | null;
  memberCount: number | null;
  /** true when MELO has an active player in this guild */
  active: boolean;
  session: PlayerSnapshot | null;
}

export interface BridgeSearchResult {
  query: string;
  source: string;
  tracks: Array<{
    identifier: string;
    title: string;
    author: string;
    durationMs: number;
    uri: string | null;
    artworkUrl: string | null;
    isStream: boolean;
    sourceName: string | null;
  }>;
  playlistName?: string | null;
}

export interface HealthReport {
  ok: boolean;
  version: string;
  uptimeSeconds: number;
  bot: { connected: boolean; pingMs: number | null; guilds: number; users: number };
  lavalink: { nodes: Array<{ id: string; connected: boolean; players: number; pingMs: number | null }> };
  database: { connected: boolean; latencyMs: number | null };
  memoryMb: number;
}

/** WebSocket messages: server → client. */
export type BridgeWsServerMessage =
  | { type: 'hello'; sessionId: string; version: string }
  | { type: 'subscribed'; guildId: string; snapshot: PlayerSnapshot | null }
  | { type: 'player'; guildId: string; snapshot: PlayerSnapshot }
  | { type: 'left-voice'; guildId: string }
  | { type: 'stats'; guilds: number; players: number; listeners: number }
  | { type: 'error'; message: string }
  | { type: 'pong'; at: number };

/** WebSocket messages: client → server. */
export type BridgeWsClientMessage =
  | { type: 'subscribe'; guildId: string }
  | { type: 'unsubscribe'; guildId: string }
  | { type: 'ping'; at: number };

export function isBridgeWsClientMessage(value: unknown): value is BridgeWsClientMessage {
  if (!value || typeof value !== 'object') return false;
  const v = value as { type?: unknown; guildId?: unknown };
  if (v.type === 'ping') return true;
  if (v.type === 'subscribe' || v.type === 'unsubscribe') return typeof v.guildId === 'string' && v.guildId.length > 0;
  return false;
}
