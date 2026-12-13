import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import nextEnv from '@next/env';
import { createHmac } from 'node:crypto';
import next from 'next';
import { WebSocketServer, WebSocket } from 'ws';
import { jwtVerify } from 'jose';
import pg from 'pg';

/**
 * MELO dashboard server.
 *
 * Next.js handles HTTP; this file adds the realtime channel:
 *
 *   browser  ──ws /ws?guild=…──▶  this server  ──HMAC ws──▶  bot bridge
 *
 * The browser authenticates with the `melo_session` cookie (verified here and
 * against the revocable session row), never sees the bridge secret, and may
 * only subscribe to guilds the user actually belongs to.
 */

// Resolve the app directory from this file, not process.cwd().
// Pterodactyl (and any `node apps/dashboard/server.js` invocation from a repo
// root) starts the process with a different cwd, and Next would then look for
// `.next` in the wrong place and refuse to boot.
const appDir = dirname(fileURLToPath(import.meta.url));

// Next reads .env / .env.local itself, but this file owns the WebSocket auth
// path, so it must load the same files *before* reading SESSION_SECRET or the
// socket would reject every valid session in a .env-only deployment.
nextEnv.loadEnvConfig(appDir, process.env.NODE_ENV !== 'production');

const dev = process.env.NODE_ENV !== 'production';
// Pterodactyl (and most PaaS) allocate a port and expose it as SERVER_PORT.
// Honour PORT for conventional hosts, then SERVER_PORT, then fall back to 3000.
const port = Number(process.env.PORT ?? process.env.SERVER_PORT ?? 3000);
const hostname = '0.0.0.0';

const app = next({ dev, hostname, port, dir: appDir });
const handle = app.getRequestHandler();

const SESSION_SECRET = process.env.SESSION_SECRET ?? '';
const BRIDGE_SECRET = process.env.BOT_BRIDGE_SECRET ?? '';
const BRIDGE_URL = (process.env.BOT_INTERNAL_URL ?? 'http://127.0.0.1:8787').replace(/\/$/, '');

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: 3,
  application_name: 'melo-dashboard-ws'
});

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

async function authenticate(req) {
  if (!SESSION_SECRET) return null;
  const token = parseCookies(req.headers.cookie).melo_session;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(SESSION_SECRET), { issuer: 'melo-dashboard' });
    const sid = String(payload.sid ?? '');
    const userId = String(payload.sub ?? '');
    if (!sid || !userId) return null;
    const result = await pool.query('SELECT user_id FROM dashboard_sessions WHERE id = $1 AND expires_at > now()', [sid]);
    if (result.rows.length === 0) return null;
    return { userId, displayName: String(payload.displayName ?? payload.username ?? 'listener') };
  } catch {
    return null;
  }
}

function bridgeSign(method, path, timestamp, body) {
  return createHmac('sha256', BRIDGE_SECRET).update(`${timestamp}.${method}.${path}.${body}`).digest('hex');
}

/** Fetch the guilds this user can control (server-to-server, HMAC). */
async function fetchAllowedGuilds(userId) {
  const timestamp = String(Date.now());
  try {
    const response = await fetch(`${BRIDGE_URL}/bridge/guilds`, {
      headers: {
        'x-melo-timestamp': timestamp,
        'x-melo-signature': bridgeSign('GET', '/bridge/guilds', timestamp, ''),
        'x-melo-actor': userId
      },
      signal: AbortSignal.timeout(6000)
    });
    if (!response.ok) return [];
    const guilds = await response.json();
    return Array.isArray(guilds) ? guilds.map((g) => g.id) : [];
  } catch {
    return [];
  }
}

async function start() {
  await app.prepare();
  const server = createServer((req, res) => handle(req, res));
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', async (req, socket, head) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    const session = await authenticate(req);
    if (!session) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (browser) => {
      handleRealtime(browser, session).catch(() => browser.close());
    });
  });

  async function handleRealtime(browser, session) {
    const allowed = new Set(await fetchAllowedGuilds(session.userId));
    const timestamp = String(Date.now());
    const upstreamUrl = `${BRIDGE_URL.replace(/^http/, 'ws')}/ws`;
    const upstream = new WebSocket(upstreamUrl, {
      headers: { 'x-melo-timestamp': timestamp, 'x-melo-signature': bridgeSign('GET', '/ws', timestamp, '') }
    });
    const subscriptions = new Set();
    let upstreamReady = false;
    const queue = [];
    const sendUpstream = (payload) => {
      if (upstream.readyState !== WebSocket.OPEN) return;
      if (!upstreamReady) {
        queue.push(payload);
        return;
      }
      upstream.send(payload);
    };

    upstream.on('open', () => {
      upstreamReady = true;
      for (const payload of queue.splice(0)) upstream.send(payload);
      browser.send(JSON.stringify({ type: 'proxy', status: 'connected', user: session.displayName }));
      // re-subscribe existing subscriptions after (re)connect
      for (const guildId of subscriptions) upstream.send(JSON.stringify({ type: 'subscribe', guildId }));
    });

    upstream.on('message', (data) => {
      const text = data.toString();
      try {
        const parsed = JSON.parse(text);
        // never forward snapshots for guilds this user cannot access
        if (parsed.guildId && !allowed.has(parsed.guildId)) return;
        if (parsed.type === 'subscribed' && parsed.guildId && !allowed.has(parsed.guildId)) return;
      } catch {
        // non-JSON payloads are dropped
        return;
      }
      if (browser.readyState === WebSocket.OPEN) browser.send(text);
    });

    upstream.on('close', () => {
      if (browser.readyState === WebSocket.OPEN) browser.send(JSON.stringify({ type: 'proxy', status: 'offline' }));
      browser.close();
    });
    upstream.on('error', () => {
      if (browser.readyState === WebSocket.OPEN) browser.send(JSON.stringify({ type: 'proxy', status: 'offline' }));
    });

    browser.on('message', (data) => {
      let message;
      try {
        message = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!message || typeof message.type !== 'string') return;
      if (message.type === 'subscribe') {
        if (typeof message.guildId !== 'string' || !allowed.has(message.guildId)) {
          browser.send(JSON.stringify({ type: 'error', message: 'You do not have access to that server.' }));
          return;
        }
        subscriptions.add(message.guildId);
        sendUpstream(JSON.stringify({ type: 'subscribe', guildId: message.guildId }));
        return;
      }
      if (message.type === 'unsubscribe') {
        subscriptions.delete(String(message.guildId ?? ''));
        sendUpstream(JSON.stringify({ type: 'unsubscribe', guildId: String(message.guildId ?? '') }));
        return;
      }
      if (message.type === 'ping') {
        browser.send(JSON.stringify({ type: 'pong', at: message.at ?? Date.now() }));
        return;
      }
      sendUpstream(JSON.stringify(message));
    });

    browser.on('close', () => {
      upstream.close();
    });
  }

  server.listen(port, hostname, () => {
    console.log(`▲ MELO dashboard ready on http://${hostname}:${port} (${dev ? 'development' : 'production'})`);
  });

  const shutdown = (signal) => {
    console.log(`[server] ${signal} received, closing`);
    wss.clients.forEach((client) => client.close());
    server.close(() => {
      pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((error) => {
  console.error('Dashboard failed to start:', error);
  process.exit(1);
});
