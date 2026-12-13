import { createHmac } from 'node:crypto';
import {
  BRIDGE_PATHS,
  type BridgeControlResult,
  type BridgeGuildSummary,
  type BridgeSearchResult,
  type HealthReport,
  type PlayerSnapshot
} from '@melo/shared';
import { getEnv } from './env';

/**
 * Server-only client for the bot's internal bridge.
 * Requests are HMAC-signed; the browser never sees the shared secret.
 */

function sign(method: string, path: string, timestamp: string, body: string): string {
  return createHmac('sha256', getEnv().BOT_BRIDGE_SECRET).update(`${timestamp}.${method}.${path}.${body}`).digest('hex');
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown, actorId?: string, timeoutMs = 8000): Promise<T | null> {
  const url = `${getEnv().BOT_INTERNAL_URL.replace(/\/$/, '')}${path}`;
  const payload = body ? JSON.stringify(body) : '';
  const timestamp = String(Date.now());
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-melo-signature': sign(method, path, timestamp, payload),
        'x-melo-timestamp': timestamp,
        ...(actorId ? { 'x-melo-actor': actorId } : {})
      },
      body: payload || undefined,
      signal: controller.signal,
      cache: 'no-store'
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const bridge = {
  isConfigured(): boolean {
    try {
      return Boolean(getEnv().BOT_BRIDGE_SECRET && getEnv().BOT_INTERNAL_URL);
    } catch {
      return false;
    }
  },
  health: () => call<HealthReport>('GET', BRIDGE_PATHS.health),
  guilds: (actorId: string) => call<BridgeGuildSummary[]>('GET', BRIDGE_PATHS.guilds, undefined, actorId),
  session: (guildId: string, userId: string) => call<{ snapshot: PlayerSnapshot | null }>('POST', BRIDGE_PATHS.session, { guildId, userId }, userId),
  search: (guildId: string, userId: string, query: string) => call<BridgeSearchResult>('POST', BRIDGE_PATHS.search, { guildId, userId, query }, userId, 15000),
  control: (guildId: string, actorId: string, action: string, params: Record<string, unknown> = {}) =>
    call<BridgeControlResult>('POST', BRIDGE_PATHS.control, { guildId, action, params, actorId }, actorId, 15000),
  voiceStatus: (guildId: string, actorId: string, action: 'apply' | 'refresh' | 'clear', channelId?: string) =>
    call<{ ok: boolean; state: { channelId: string; text: string; updatedAt: number; error: string | null } | null }>(
      'POST',
      BRIDGE_PATHS.voiceStatus,
      { guildId, actorId, action, channelId },
      actorId,
      8000
    )
};

/** Signature used by `app/api/bridge/ws/route.ts` when proxying the socket. */
export function websocketAuthHeader(): { timestamp: string; signature: string } {
  const timestamp = String(Date.now());
  return { timestamp, signature: sign('GET', BRIDGE_PATHS.ws, timestamp, '') };
}
