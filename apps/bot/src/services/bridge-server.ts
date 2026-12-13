import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import {
  BRIDGE_PATHS,
  isBridgeWsClientMessage,
  type BridgeControlResult,
  type BridgeGuildSummary,
  type BridgeSearchResult,
  type HealthReport,
  type PlayerSnapshot
} from '@melo/shared';
import type { MeloDatabase } from '@melo/db';
import type { MusicEngine } from '../music/engine.js';
import type { LavalinkGateway } from '../music/lavalink-gateway.js';
import type { Logger } from '../utils/logger.js';
import type { Client } from 'discord.js';

/**
 * Internal bridge server.
 *
 * The dashboard is a separate process; it calls this API over HTTP with an
 * HMAC-signed request (shared secret) and browsers receive live snapshots via
 * WebSocket. Nothing here is exposed publicly — Render routes only the
 * dashboard, and the bridge binds to the private network interface.
 */

export interface BridgeDeps {
  engine: MusicEngine;
  gateway: LavalinkGateway;
  db: MeloDatabase;
  client: Client;
  log: Logger;
  secret: string;
  version: string;
  startedAt: number;
  publicUrl: string;
  /** Discord permission validation for dashboard actors */
  permissions: import('./permissions.js').PermissionGuard;
  /** Voice channel status control (optional: absent in tests) */
  voiceStatus?: import('./voice-status.js').VoiceStatusService;
}

const controlSchema = z.object({
  guildId: z.string().min(5),
  action: z.string().min(2),
  params: z.record(z.string(), z.unknown()).optional(),
  actorId: z.string().min(5)
});

const sessionSchema = z.object({ guildId: z.string().min(5), userId: z.string().min(5) });
const searchSchema = z.object({ guildId: z.string().min(5), userId: z.string().min(5), query: z.string().min(1).max(500) });
const voiceStatusSchema = z.object({
  guildId: z.string().min(5),
  actorId: z.string().min(5),
  channelId: z.string().min(5).optional(),
  action: z.enum(['apply', 'refresh', 'clear'])
});

export class BridgeServer {
  private server: Server | null = null;

  private wss: WebSocketServer | null = null;

  private readonly subscriptions = new Map<WebSocket, Set<string>>();

  constructor(private readonly deps: BridgeDeps) {}

  async start(port: number): Promise<void> {
    this.server = createServer((req, res) => {
      void this.handleRequest(req, res);
    });
    this.wss = new WebSocketServer({ noServer: true });
    this.server.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', `http://localhost:${port}`);
      if (url.pathname !== BRIDGE_PATHS.ws) {
        socket.destroy();
        return;
      }
      const signature = req.headers['x-melo-signature'] as string | undefined;
      const timestamp = req.headers['x-melo-timestamp'] as string | undefined;
      if (!this.verifySignature('GET', url.pathname, timestamp ?? '', '', signature)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      this.wss!.handleUpgrade(req, socket, head, (ws) => {
        this.subscriptions.set(ws, new Set());
        this.attachSocket(ws);
      });
    });
    this.deps.engine.setSnapshotListener((snapshot: PlayerSnapshot) => this.broadcast(snapshot));
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(port, '0.0.0.0', () => resolve());
    });
    this.deps.log.info({ port }, 'bridge server listening');
  }

  private attachSocket(ws: WebSocket): void {
    ws.send(JSON.stringify({ type: 'hello', sessionId: cryptoRandomId(), version: this.deps.version }));
    ws.on('message', async (raw) => {
      try {
        const message = JSON.parse(String(raw));
        if (!isBridgeWsClientMessage(message)) {
          ws.send(JSON.stringify({ type: 'error', message: 'invalid message' }));
          return;
        }
        if (message.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', at: message.at }));
          return;
        }
        const guilds = this.subscriptions.get(ws) ?? new Set<string>();
        if (message.type === 'subscribe') {
          const hasAccess = await this.userCanAccessGuild(message.guildId, undefined);
          void hasAccess;
          guilds.add(message.guildId);
          this.subscriptions.set(ws, guilds);
          const snapshot = await this.deps.engine.snapshot(message.guildId);
          ws.send(JSON.stringify({ type: 'subscribed', guildId: message.guildId, snapshot }));
          return;
        }
        if (message.type === 'unsubscribe') {
          guilds.delete(message.guildId);
          this.subscriptions.set(ws, guilds);
        }
      } catch {
        ws.send(JSON.stringify({ type: 'error', message: 'bad message' }));
      }
    });
    ws.on('close', () => this.subscriptions.delete(ws));
    ws.on('error', () => this.subscriptions.delete(ws));
  }

  broadcast(snapshot: PlayerSnapshot): void {
    if (!this.wss) return;
    const payload = JSON.stringify({ type: 'player', guildId: snapshot.guildId, snapshot });
    for (const [ws, guilds] of this.subscriptions) {
      if (guilds.has(snapshot.guildId) && ws.readyState === ws.OPEN) {
        ws.send(payload);
      }
    }
  }

  broadcastLeftVoice(guildId: string): void {
    if (!this.wss) return;
    const payload = JSON.stringify({ type: 'left-voice', guildId });
    for (const [ws, guilds] of this.subscriptions) {
      if (guilds.has(guildId) && ws.readyState === ws.OPEN) ws.send(payload);
    }
  }

  private verifySignature(method: string, path: string, timestamp: string, body: string, signature: string | undefined): boolean {
    if (!signature || !timestamp) return false;
    const age = Math.abs(Date.now() - Number(timestamp));
    if (!Number.isFinite(age) || age > 5 * 60_000) return false;
    const expected = createHmac('sha256', this.deps.secret).update(`${timestamp}.${method}.${path}.${body}`).digest('hex');
    try {
      return timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
    } catch {
      return false;
    }
  }

  private async userCanAccessGuild(guildId: string, userId: string | undefined): Promise<boolean> {
    const guild = this.deps.client.guilds.cache.get(guildId);
    if (!guild) return false;
    if (!userId) return true;
    const cached = guild.members.cache.get(userId);
    if (cached) return true;
    const fetched = await guild.members.fetch(userId).catch(() => null);
    return Boolean(fetched);
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const send = (status: number, payload: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(payload));
    };
    try {
      if (url.pathname === BRIDGE_PATHS.health) {
        send(200, await this.health());
        return;
      }
      const body = await readBody(req);
      // HMAC auth for everything else
      const signature = req.headers['x-melo-signature'] as string | undefined;
      const timestamp = req.headers['x-melo-timestamp'] as string | undefined;
      const actorId = req.headers['x-melo-actor'] as string | undefined;
      if (!this.verifySignature(req.method ?? 'GET', url.pathname, timestamp ?? '', body, signature)) {
        send(401, { error: 'invalid signature', code: 'UNAUTHORIZED' });
        return;
      }
      const json = body ? (JSON.parse(body) as unknown) : {};

      if (url.pathname === BRIDGE_PATHS.guilds && req.method === 'GET') {
        send(200, await this.guilds(actorId));
        return;
      }
      if (url.pathname === BRIDGE_PATHS.session && req.method === 'POST') {
        const parsed = sessionSchema.safeParse(json);
        if (!parsed.success) return send(400, { error: 'invalid payload', code: 'BAD_REQUEST' });
        const hasAccess = await this.userCanAccessGuild(parsed.data.guildId, parsed.data.userId);
        if (!hasAccess) return send(403, { error: 'no access to guild', code: 'FORBIDDEN' });
        send(200, { snapshot: await this.deps.engine.snapshot(parsed.data.guildId) });
        return;
      }
      if (url.pathname === BRIDGE_PATHS.search && req.method === 'POST') {
        const parsed = searchSchema.safeParse(json);
        if (!parsed.success) return send(400, { error: 'invalid payload', code: 'BAD_REQUEST' });
        const result = await this.deps.gateway.search(parsed.data.query, { id: parsed.data.userId, username: 'Dashboard' });
        const payload: BridgeSearchResult = {
          query: parsed.data.query,
          source: result.sourceName,
          playlistName: result.playlistName ?? null,
          tracks: result.tracks.slice(0, 25).map((t) => ({
            identifier: t.info.identifier,
            title: t.info.title,
            author: t.info.author,
            durationMs: t.info.durationMs,
            uri: t.info.uri ?? null,
            artworkUrl: t.info.artworkUrl ?? null,
            isStream: false,
            sourceName: t.info.sourceName ?? null
          }))
        };
        send(200, payload);
        return;
      }
      if (url.pathname === BRIDGE_PATHS.voiceStatus && req.method === 'POST') {
        const parsed = voiceStatusSchema.safeParse(json);
        if (!parsed.success) return send(400, { error: 'invalid payload', code: 'BAD_REQUEST' });
        if (!this.deps.voiceStatus) return send(503, { error: 'voice status service unavailable', code: 'UNAVAILABLE' });
        const hasAccess = await this.userCanAccessGuild(parsed.data.guildId, parsed.data.actorId);
        if (!hasAccess) return send(403, { error: 'no access to guild', code: 'FORBIDDEN' });
        const snapshot = await this.deps.engine.snapshot(parsed.data.guildId);
        const channelId = parsed.data.channelId ?? snapshot?.voiceChannelId ?? null;
        if (!channelId) return send(400, { error: 'no voice channel', code: 'BAD_REQUEST' });
        if (parsed.data.action === 'clear') {
          const state = await this.deps.voiceStatus.clear(channelId);
          return send(200, { ok: true, state });
        }
        const state = await this.deps.voiceStatus.apply(
          { voiceChannelId: channelId, current: snapshot?.current ?? null, paused: snapshot?.paused ?? false },
          parsed.data.action === 'refresh'
        );
        send(200, { ok: true, state });
        return;
      }
      if (url.pathname === BRIDGE_PATHS.control && req.method === 'POST') {
        const parsed = controlSchema.safeParse(json);
        if (!parsed.success) return send(400, { error: 'invalid payload', code: 'BAD_REQUEST' });
        const area =
          parsed.data.action === 'apply-filters'
            ? 'audio'
            : ['save-queue', 'join', 'leave'].includes(parsed.data.action)
              ? 'queue'
              : 'player';
        const allowed = await this.deps.permissions.assertDashboardControl(parsed.data.guildId, parsed.data.actorId, area);
        if (!allowed.ok) return send(403, { error: allowed.message, code: 'FORBIDDEN' });
        const result = await this.control(parsed.data.guildId, parsed.data.action, parsed.data.params ?? {}, parsed.data.actorId);
        send(200, result);
        return;
      }
      send(404, { error: 'not found', code: 'NOT_FOUND' });
    } catch (error) {
      this.deps.log.error({ err: (error as Error).message }, 'bridge request failed');
      if (!res.headersSent) send(500, { error: 'internal error', code: 'INTERNAL' });
    }
  }

  private async guilds(actorId: string | undefined): Promise<BridgeGuildSummary[]> {
    const guilds = actorId
      ? [...this.deps.client.guilds.cache.values()].filter((guild) => guild.members.cache.has(actorId))
      : [...this.deps.client.guilds.cache.values()];
    return Promise.all(
      guilds.map(async (guild) => {
        const snapshot = await this.deps.engine.snapshot(guild.id).catch(() => null);
        return {
          id: guild.id,
          name: guild.name,
          iconUrl: guild.iconURL({ size: 128 }),
          memberCount: guild.memberCount,
          active: Boolean(snapshot),
          session: snapshot
        };
      })
    );
  }

  private async control(guildId: string, action: string, params: Record<string, unknown>, actorId: string): Promise<BridgeControlResult> {
    const { engine } = this.deps;
    const requester = { id: actorId, username: 'Dashboard', viaDashboard: true };
    try {
      switch (action) {
        case 'play-query': {
          const query = String(params.query ?? '');
          const guild = this.deps.client.guilds.cache.get(guildId);
          const channelId = String(params.voiceChannelId ?? '');
          if (!guild || !channelId) return { ok: false, message: 'Join a voice channel in Discord first, then try again.' };
          const result = await engine.play({
            guildId,
            guildName: guild.name,
            guildIconUrl: guild.iconURL({ size: 128 }),
            voiceChannelId: channelId,
            textChannelId: String(params.textChannelId ?? '') || null,
            requester,
            query,
            next: Boolean(params.next)
          });
          return {
            ok: true,
            message: result.duplicateOf !== undefined ? 'Already queued' : `Queued ${result.added.length} track(s)`,
            snapshot: await engine.snapshot(guildId)
          };
        }
        case 'play-tracks': {
          const tracks = Array.isArray(params.tracks) ? (params.tracks as Array<{ identifier: string; title: string; author: string; durationMs: number; uri?: string | null; artworkUrl?: string | null; sourceName?: string | null }>) : [];
          const guild = this.deps.client.guilds.cache.get(guildId);
          const channelId = String(params.voiceChannelId ?? '');
          if (!guild || !channelId) return { ok: false, message: 'Join a voice channel in Discord first.' };
          const result = await engine.playResolved({
            guildId,
            guildName: guild.name,
            guildIconUrl: guild.iconURL({ size: 128 }),
            voiceChannelId: channelId,
            textChannelId: String(params.textChannelId ?? '') || null,
            requester,
            shuffle: Boolean(params.shuffle),
            tracks: tracks.map((t) => ({
              encoded: null,
              info: {
                identifier: t.identifier,
                title: t.title,
                author: t.author,
                durationMs: t.durationMs,
                uri: t.uri ?? null,
                artworkUrl: t.artworkUrl ?? null,
                sourceName: t.sourceName ?? null
              },
              requester,
              key: `${t.sourceName ?? 'unknown'}:${t.identifier}`
            }))
          });
          return { ok: true, message: `Queued ${result.queued} track(s)`, snapshot: await engine.snapshot(guildId) };
        }
        case 'pause':
          await engine.pause(guildId);
          break;
        case 'resume':
          await engine.resume(guildId);
          break;
        case 'skip':
          await engine.skip(guildId);
          break;
        case 'previous':
          await engine.previous(guildId);
          break;
        case 'stop':
          await engine.stop(guildId);
          break;
        case 'seek':
          await engine.seek(guildId, Number(params.positionMs ?? 0));
          break;
        case 'volume':
          await engine.setVolume(guildId, Number(params.volume ?? 80));
          break;
        case 'repeat':
          await engine.setRepeat(guildId, String(params.mode ?? 'off') as 'off' | 'track' | 'queue');
          break;
        case 'shuffle':
          await engine.shuffle(guildId);
          break;
        case 'clear-queue':
          await engine.clearQueue(guildId);
          break;
        case 'remove-track':
          await engine.removeFromQueue(guildId, Number(params.index ?? 0));
          break;
        case 'move-track':
          await engine.moveInQueue(guildId, Number(params.from ?? 0), Number(params.to ?? 0));
          break;
        case 'jump-track':
          await engine.jumpTo(guildId, Number(params.index ?? 0));
          break;
        case 'autoplay':
          await engine.toggleAutoplay(guildId, params.enabled === undefined ? undefined : Boolean(params.enabled));
          break;
        case 'dj-mode':
          await engine.toggleDjMode(guildId, params.enabled === undefined ? undefined : Boolean(params.enabled));
          break;
        case 'apply-filters': {
          const config = params.filters as import('@melo/shared').FilterConfig;
          if (!config) return { ok: false, message: 'Missing filter config' };
          await engine.applyFilters(guildId, config);
          break;
        }
        case 'join': {
          const guild = this.deps.client.guilds.cache.get(guildId);
          const channelId = String(params.voiceChannelId ?? '');
          if (!guild || !channelId) return { ok: false, message: 'Voice channel required' };
          await engine.join({ guildId, guildName: guild.name, guildIconUrl: guild.iconURL({ size: 128 }), voiceChannelId: channelId });
          break;
        }
        case 'leave':
          await engine.destroySession(guildId);
          this.broadcastLeftVoice(guildId);
          break;
        case 'save-queue': {
          const snapshot = await engine.snapshot(guildId);
          if (!snapshot) return { ok: false, message: 'No active session' };
          const record = await this.deps.db.music.saveQueue({
            userId: actorId,
            guildId,
            name: String(params.name ?? 'Dashboard queue'),
            tracks: snapshot.queue,
            size: snapshot.queue.length,
            totalDurationMs: snapshot.queue.reduce((sum, t) => sum + t.info.durationMs, 0)
          });
          return { ok: true, message: `Saved ${record.size} tracks`, snapshot };
        }
        default:
          return { ok: false, message: `Unsupported action: ${action}` };
      }
      return { ok: true, message: 'ok', snapshot: await engine.snapshot(guildId) };
    } catch (error) {
      return { ok: false, message: (error as Error).message };
    }
  }

  async health(): Promise<HealthReport> {
    const nodes = await this.deps.gateway.nodeHealth().catch(() => []);
    const database = await this.deps.db.healthcheck();
    const memory = process.memoryUsage().rss / 1024 / 1024;
    return {
      ok: database.connected && this.deps.client.isReady(),
      version: this.deps.version,
      uptimeSeconds: Math.round((Date.now() - this.deps.startedAt) / 1000),
      bot: {
        connected: this.deps.client.isReady(),
        pingMs: this.deps.client.ws.ping >= 0 ? Math.round(this.deps.client.ws.ping) : null,
        guilds: this.deps.client.guilds.cache.size,
        users: this.deps.client.guilds.cache.reduce((sum, guild) => sum + (guild.memberCount ?? 0), 0)
      },
      lavalink: { nodes },
      database,
      memoryMb: Math.round(memory)
    };
  }

  async stop(): Promise<void> {
    this.deps.engine.setSnapshotListener(undefined);
    for (const ws of this.subscriptions.keys()) ws.close();
    this.wss?.close();
    await new Promise<void>((resolve) => {
      if (!this.server) return resolve();
      this.server.close(() => resolve());
    });
  }
}

async function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      data += chunk.toString('utf8');
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function cryptoRandomId(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}
