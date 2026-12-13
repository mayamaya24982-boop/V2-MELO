import { describe, expect, it } from 'vitest';
import { LavalinkManager } from 'lavalink-client';
import {
  describeSecurePortProblem,
  SECURE_PORT,
  validateLavalinkConfig,
  type LavalinkConfigInput
} from '../../apps/bot/src/config/lavalink.js';

const base: LavalinkConfigInput = {
  host: '10.0.0.5',
  port: 2333,
  password: 'youshallnotpass',
  secureRaw: 'false',
  nodeId: 'melo-main',
  extraNodesRaw: ''
};

/**
 * Regression tests for a fatal startup crash reported from a live Pterodactyl
 * console:
 *
 *     Fatal startup error: SyntaxError: If secure is true, then the port must be 443
 *         at new LavalinkNode (.../lavalink-client/dist/index.mjs:1715:63)
 *     container@pterodactyl~ Server marked as offline...
 *
 * `LAVALINK_SECURE=true` was set alongside `LAVALINK_PORT=25569`. The client
 * throws in the constructor for that combination, so the throw escaped
 * `main()`, hit `process.exit(1)`, and every command went offline — not just
 * music. Validation now reports the fault and drops the node instead.
 */
describe('lavalink node configuration', () => {
  it('accepts the ordinary plain-HTTP setup', () => {
    const result = validateLavalinkConfig({ ...base, port: 2333, secureRaw: 'false' });
    expect(result.problems).toEqual([]);
    expect(result.degraded).toBe(false);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]).toMatchObject({ host: '10.0.0.5', port: 2333, secure: false });
  });

  it('accepts a non-standard port when secure is false', () => {
    // Pterodactyl allocations are arbitrary; only `secure` constrains the port.
    const result = validateLavalinkConfig({ ...base, port: 25569, secureRaw: 'false' });
    expect(result.problems).toEqual([]);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]!.port).toBe(25569);
  });

  it('reproduces and neutralises the production crash: secure with a non-443 port', () => {
    const result = validateLavalinkConfig({ ...base, port: 25569, secureRaw: 'true' });

    // The node is dropped, so nothing is handed to the constructor that throws.
    expect(result.nodes).toEqual([]);
    expect(result.degraded).toBe(true);

    const problem = result.problems.join(' ');
    expect(problem).toMatch(/requires LAVALINK_PORT=443/);
    expect(problem).toMatch(/25569/);
    expect(problem).toMatch(/LAVALINK_SECURE=false/);
  });

  it('proves the dropped configuration really does throw when passed to the client', () => {
    // Guards the assumption behind the whole fix: if lavalink-client ever
    // relaxed this, the test fails and the validation can be revisited.
    expect(
      () =>
        new LavalinkManager({
          nodes: [{ id: 'melo-main', host: '10.0.0.5', port: 25569, authorization: 'x', secure: true }],
          sendToShard: () => undefined
        } as never)
    ).toThrow(/If secure is true, then the port must be 443/);
  });

  it('allows secure on port 443', () => {
    const result = validateLavalinkConfig({ ...base, port: SECURE_PORT, secureRaw: 'true' });
    expect(result.problems).toEqual([]);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]).toMatchObject({ port: 443, secure: true });
  });

  it('reports a misspelled secure flag instead of quietly treating it as false', () => {
    const result = validateLavalinkConfig({ ...base, secureRaw: 'tru' });
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]!.secure).toBe(false);
    expect(result.problems.join(' ')).toMatch(/LAVALINK_SECURE="tru" is not a boolean/);
  });

  it('accepts case and whitespace variations of the secure flag', () => {
    for (const value of ['TRUE', ' True ', 'yes', '1', 'on']) {
      const result = validateLavalinkConfig({ ...base, port: SECURE_PORT, secureRaw: value });
      expect(result.nodes[0], `expected ${JSON.stringify(value)} to parse as true`).toMatchObject({ secure: true });
    }
  });

  it('rejects a port outside 1-65535', () => {
    for (const port of [0, -1, 70000, 1.5]) {
      const result = validateLavalinkConfig({ ...base, port });
      expect(result.nodes).toEqual([]);
      expect(result.problems.join(' ')).toMatch(/not a valid port/);
    }
  });

  it('keeps the documented host:port:password extra-node format working', () => {
    const result = validateLavalinkConfig({ ...base, extraNodesRaw: '10.0.0.6:2334:secret' });
    expect(result.problems).toEqual([]);
    expect(result.nodes).toHaveLength(2);
    expect(result.nodes[1]).toMatchObject({ id: 'extra-1', host: '10.0.0.6', port: 2334, authorization: 'secret' });
  });

  it('accepts the explicit id|host|port|password|secure format', () => {
    const result = validateLavalinkConfig({ ...base, extraNodesRaw: 'eu|10.0.0.7|443|pw|true' });
    expect(result.nodes).toHaveLength(2);
    expect(result.nodes[1]).toMatchObject({ id: 'eu', host: '10.0.0.7', port: 443, secure: true });
  });

  it('skips an incomplete extra node with a message rather than throwing', () => {
    const result = validateLavalinkConfig({ ...base, extraNodesRaw: 'onlyahost' });
    expect(result.nodes).toHaveLength(1);
    expect(result.degraded).toBe(true);
    expect(result.problems.join(' ')).toMatch(/is incomplete/);
  });

  it('describeSecurePortProblem mirrors the client rule exactly', () => {
    expect(describeSecurePortProblem(false, 25569)).toBeNull();
    expect(describeSecurePortProblem(true, 443)).toBeNull();
    expect(describeSecurePortProblem(true, 25569)).not.toBeNull();
  });
});
