import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../apps/bot/src/config/env.js';

/**
 * Pterodactyl exposes exactly ONE routable port per server, as SERVER_PORT.
 * The bridge must bind that port, or the dashboard on another node can never
 * reach it (BOT_HTTP_PORT=0 means "use the allocated port").
 */
const base = {
  DISCORD_TOKEN: 'x'.repeat(30),
  DISCORD_CLIENT_ID: '1'.repeat(18),
  DATABASE_URL: 'postgres://u:p@h:5432/d',
};

const portFor = (extra: Record<string, string | undefined>) =>
  loadConfig({ ...base, ...extra } as NodeJS.ProcessEnv).env.BOT_HTTP_PORT;

describe('bridge port resolution', () => {
  it('uses SERVER_PORT when BOT_HTTP_PORT is 0', () => {
    expect(portFor({ BOT_HTTP_PORT: '0', SERVER_PORT: '25123' })).toBe(25123);
  });

  it('falls back to 8787 for local development', () => {
    expect(portFor({ BOT_HTTP_PORT: '0' })).toBe(8787);
    expect(portFor({})).toBe(8787);
  });

  it('ignores a non-numeric SERVER_PORT instead of binding NaN', () => {
    expect(portFor({ BOT_HTTP_PORT: '0', SERVER_PORT: 'abc' })).toBe(8787);
  });

  it('ignores an out-of-range SERVER_PORT', () => {
    expect(portFor({ BOT_HTTP_PORT: '0', SERVER_PORT: '99999' })).toBe(8787);
    expect(portFor({ BOT_HTTP_PORT: '0', SERVER_PORT: '0' })).toBe(8787);
  });

  it('honours an explicit BOT_HTTP_PORT over SERVER_PORT', () => {
    expect(portFor({ BOT_HTTP_PORT: '9000', SERVER_PORT: '25123' })).toBe(9000);
  });

  it('rejects a port above the TCP range', () => {
    expect(() => portFor({ BOT_HTTP_PORT: '70000' })).toThrow();
  });
});
