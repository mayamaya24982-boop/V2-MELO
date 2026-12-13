import { describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { WebSocketServer } from 'ws';
import { LavalinkManager } from 'lavalink-client';
import { classifyDisconnect } from '../../apps/bot/src/music/lavalink-gateway.js';

/**
 * Regression tests for a live console loop:
 *
 *   {"module":"lavalink","node":"melo-main","reason":{"code":1000,
 *    "reason":"proxy-close:lavalink-error"},"msg":"lavalink node disconnected"}
 *   {"module":"lavalink","node":"melo-main","msg":"lavalink node connected"}
 *
 * repeating every ~5 seconds.
 *
 * A clean WebSocket close (code 1000) carrying `lavalink-error` means Lavalink
 * accepted the socket and then refused it — the canonical cause is a password
 * mismatch. lavalink-client reconnects for *any* 1000 close except an explicit
 * `Node-Destroy`, so the cycle repeats indefinitely with a reason that never
 * names the cause.
 */

describe('classifyDisconnect', () => {
  it('recognises a Lavalink error close as an authentication/health failure', () => {
    const result = classifyDisconnect({ code: 1000, reason: 'proxy-close:lavalink-error' });
    expect(result.kind).toBe('rejected');
    expect(result.hint).toMatch(/LAVALINK_PASSWORD/);
    expect(result.hint).toMatch(/application\.yml/);
  });

  it('recognises the bare reason without the proxy prefix', () => {
    expect(classifyDisconnect({ code: 1000, reason: 'lavalink-error' }).kind).toBe('rejected');
  });

  it('treats an ordinary drop as a plain disconnect', () => {
    const result = classifyDisconnect({ code: 1006, reason: 'Socket got terminated due to no ping connection' });
    expect(result.kind).toBe('dropped');
    expect(result.hint).toBeNull();
  });

  it('treats a missing reason as a plain disconnect', () => {
    expect(classifyDisconnect(undefined).kind).toBe('dropped');
  });

  it('does not mistake a healthy reconnect for a rejection', () => {
    expect(classifyDisconnect({ code: 1001, reason: 'going away' }).kind).toBe('dropped');
  });
});

describe('unbounded reconnect loop', () => {
  it('reproduces the loop and shows why it must be bounded', async () => {
    // A faithful mini-Lavalink: answers /v4/info so the node opens, then
    // rejects the socket the way Lavalink does when the password is wrong.
    let connections = 0;
    const server: Server = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ version: { semver: '4.0.0', major: 4 }, sourceManagers: [] }));
    });
    const wss = new WebSocketServer({ server });
    wss.on('connection', (socket, req) => {
      connections += 1;
      if (req.headers.authorization !== 'correct-password') socket.close(1000, 'lavalink-error');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    const manager = new LavalinkManager({
      nodes: [{ id: 'n', host: '127.0.0.1', port, authorization: 'WRONG', secure: false, retryDelay: 120, retryAmount: 10 }],
      sendToShard: () => undefined
    } as never);

    const disconnects: unknown[] = [];
    manager.nodeManager.on('disconnect', (_node, reason) => disconnects.push(reason));
    manager.nodeManager.on('error', () => undefined);
    manager.init({ id: '1', username: 'test' } as never);

    await new Promise((resolve) => setTimeout(resolve, 900));

    // The library keeps reconnecting; nothing in it bounds the attempts.
    expect(connections).toBeGreaterThan(2);
    expect(disconnects.length).toBeGreaterThan(2);

    // Every one of them is the reason this fix classifies.
    for (const reason of disconnects) {
      expect(classifyDisconnect(reason as { code?: number; reason?: string }).kind).toBe('rejected');
    }

    manager.nodeManager.nodes.clear();
    wss.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }, 15_000);
});

describe('bounded retry configuration', () => {
  it('gives up instead of retrying forever', async () => {
    const warn = vi.fn();
    const manager = new LavalinkManager({
      nodes: [
        {
          id: 'n',
          host: '127.0.0.1',
          port: 1, // nothing listens here
          authorization: 'x',
          secure: false,
          retryAmount: 2,
          retryDelay: 50,
          retryTimespan: 1_000
        }
      ],
      sendToShard: () => undefined
    } as never);

    const errors: Error[] = [];
    manager.nodeManager.on('error', (_n, error) => errors.push(error as Error));
    manager.nodeManager.on('disconnect', () => warn());
    manager.init({ id: '1', username: 'test' } as never);

    await new Promise((resolve) => setTimeout(resolve, 1200));

    // retryTimespan + retryAmount means the node destroys itself rather than
    // looping, and the error says so.
    expect(errors.some((e) => /Unable to connect after/i.test(e.message))).toBe(true);
    warn.mockClear();
  }, 15_000);
});
