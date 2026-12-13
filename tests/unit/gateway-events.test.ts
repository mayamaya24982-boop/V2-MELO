import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Events } from 'discord.js';
import { PGlite } from '@electric-sql/pglite';
import { MeloDatabase, fromQueryable } from '@melo/db';
import { registerEvents, type EventDeps } from '../../apps/bot/src/events/handlers.js';

/**
 * Exercises the real gateway handlers through a fake Client that records
 * listeners and lets the test fire events. This is the only way to prove the
 * GuildCreate / GuildMemberAdd behaviour without a live Discord connection, and
 * it runs the actual handler code, not a reimplementation of it.
 */

const SCHEMA = join(process.cwd(), 'database/migrations/0001_init.sql');

interface FakeClient {
  handlers: Map<string, (...args: unknown[]) => unknown>;
  on: (event: string, handler: (...args: unknown[]) => unknown) => void;
  once: (event: string, handler: (...args: unknown[]) => unknown) => void;
  emit: (event: string, ...args: unknown[]) => Promise<void>;
}

function fakeClient(): FakeClient {
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  return {
    handlers,
    on: (event, handler) => void handlers.set(event, handler),
    once: (event, handler) => void handlers.set(event, handler),
    emit: async (event, ...args) => {
      const handler = handlers.get(event);
      if (handler) await handler(...args);
    }
  };
}

const silentLog = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn()
} as never;

let pg: PGlite;
let db: MeloDatabase;
let client: FakeClient;

beforeAll(async () => {
  pg = await PGlite.create();
  await pg.exec(await readFile(SCHEMA, 'utf8'));
  db = await MeloDatabase.fromClient(await fromQueryable(pg));
});

afterAll(async () => {
  await pg.close();
});

function buildDeps(overrides: Partial<EventDeps> = {}): EventDeps {
  client = fakeClient();
  const deps = {
    client: client as never,
    gateway: { manager: { on: () => undefined }, init: () => undefined } as never,
    ctx: {
      db,
      log: silentLog,
      config: { version: 'test', publicUrl: 'https://example.test', applicationId: '' },
      engine: { subscribe: () => undefined }
    } as never,
    ...overrides
  };
  registerEvents(deps as EventDeps);
  return deps as EventDeps;
}

describe('GuildCreate — new server joins', () => {
  it('persists the guild and logs command availability without registering per-guild', async () => {
    const restPut = vi.fn();
    const rest = { get: vi.fn(), put: restPut, delete: vi.fn() };
    buildDeps({ rest: rest as never });

    const guild = {
      id: '930000000000000001',
      name: 'Newly Added Server',
      icon: 'icon-hash',
      ownerId: '910000000000000099',
      memberCount: 42,
      // Discord populates this from the guild payload; 0 means "not yet propagated".
      commands: { cache: { size: 0 } }
    };

    await client.emit(Events.GuildCreate, guild);

    const row = await db.guilds.get(guild.id);
    expect(row?.name).toBe('Newly Added Server');
    expect(row?.memberCount).toBe(42);

    // The critical assertion: joining a guild must NOT hit the command API.
    expect(restPut).not.toHaveBeenCalled();
    expect((silentLog as unknown as { info: ReturnType<typeof vi.fn> }).info).toHaveBeenCalledWith(
      expect.objectContaining({ guildId: guild.id, commandsAvailable: 0 }),
      expect.stringContaining('new guild')
    );
  });

  it('reports inherited commands when Discord already propagated them', async () => {
    buildDeps();
    const guild = {
      id: '930000000000000002',
      name: 'Propagated',
      icon: null,
      ownerId: null,
      memberCount: 5,
      commands: { cache: { size: 38 } }
    };
    await client.emit(Events.GuildCreate, guild);
    expect((silentLog as unknown as { info: ReturnType<typeof vi.fn> }).info).toHaveBeenCalledWith(
      expect.objectContaining({ commandsAvailable: 38 }),
      expect.stringContaining('inherited')
    );
  });

  it('survives a database failure without throwing into the gateway', async () => {
    const brokenDb = {
      guilds: { upsert: () => Promise.reject(new Error('db down')) },
      users: { ensure: () => Promise.resolve() }
    };
    client = fakeClient();
    registerEvents({
      client: client as never,
      gateway: { manager: { on: () => undefined }, init: () => undefined } as never,
      ctx: { db: brokenDb, log: silentLog, config: {}, engine: { subscribe: () => undefined } } as never
    } as EventDeps);

    await expect(
      client.emit(Events.GuildCreate, {
        id: '930000000000000003', name: 'x', icon: null, ownerId: null, memberCount: 1,
        commands: { cache: { size: 1 } }
      })
    ).resolves.toBeUndefined();
  });
});

describe('GuildMemberAdd — new user joins', () => {
  it('creates the user row and performs no command registration', async () => {
    const restPut = vi.fn();
    buildDeps({ rest: { get: vi.fn(), put: restPut, delete: vi.fn() } as never });

    const member = {
      id: '910000000000000500',
      guild: { id: '930000000000000010' },
      user: { bot: false }
    };

    await client.emit(Events.GuildMemberAdd, member);

    const user = await db.users.get(member.id);
    expect(user?.id).toBe(member.id);
    expect(restPut).not.toHaveBeenCalled();
  });

  it('ignores bots', async () => {
    buildDeps();
    await client.emit(Events.GuildMemberAdd, {
      id: '910000000000000501',
      guild: { id: '930000000000000010' },
      user: { bot: true }
    });
    expect(await db.users.get('910000000000000501')).toBeNull();
  });

  it('is idempotent when the same member event arrives twice', async () => {
    buildDeps();
    const member = { id: '910000000000000502', guild: { id: '930000000000000010' }, user: { bot: false } };
    await client.emit(Events.GuildMemberAdd, member);
    await client.emit(Events.GuildMemberAdd, member);
    const { rows } = await pg.query<{ count: string }>('SELECT count(*)::text AS c FROM users WHERE id = $1', [member.id]);
    expect(rows[0]!.c).toBe('1');
  });

  it('does not throw when the database is unavailable', async () => {
    client = fakeClient();
    registerEvents({
      client: client as never,
      gateway: { manager: { on: () => undefined }, init: () => undefined } as never,
      ctx: {
        db: { users: { ensure: () => Promise.reject(new Error('db down')) } },
        log: silentLog,
        config: {},
        engine: { subscribe: () => undefined }
      } as never
    } as EventDeps);
    await expect(
      client.emit(Events.GuildMemberAdd, { id: '1', guild: { id: '2' }, user: { bot: false } })
    ).resolves.toBeUndefined();
  });
});

describe('ClientReady — command synchronisation on boot', () => {
  it('synchronises global commands using the bot user id as the application id', async () => {
    const calls: string[] = [];
    const rest = {
      get: async (route: string) => {
        calls.push(`GET ${route}`);
        return [{ name: 'play', description: 'x', type: 1, id: '1' }];
      },
      put: async (route: string) => {
        calls.push(`PUT ${route}`);
        return [];
      },
      delete: async (route: string) => {
        calls.push(`DELETE ${route}`);
        return {};
      }
    };
    buildDeps({ rest: rest as never });

    const readyClient = {
      user: { id: '111111111111111111', tag: 'MELO#0001', setPresence: () => undefined },
      guilds: { cache: new Map() }
    };

    await client.emit(Events.ClientReady, readyClient);

    // The application id must be the bot's own user id, not DISCORD_CLIENT_ID
    // passthrough, because that is what the token is scoped to.
    expect(calls[0]).toBe('GET /applications/111111111111111111/commands');
  });

  it('keeps the bot running when command sync fails', async () => {
    const rest = {
      get: async () => {
        throw Object.assign(new Error('401 Unauthorized'), { status: 401 });
      },
      put: vi.fn(),
      delete: vi.fn()
    };
    buildDeps({ rest: rest as never });

    await expect(
      client.emit(Events.ClientReady, {
        user: { id: '2222', tag: 'MELO#0002', setPresence: () => undefined },
        guilds: { cache: new Map() }
      })
    ).resolves.toBeUndefined();

    expect((silentLog as unknown as { error: ReturnType<typeof vi.fn> }).error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.stringContaining('401') }),
      expect.stringContaining('synchronisation failed')
    );
  });
});

describe('ClientReady — DISCORD_CLIENT_ID mismatch', () => {
  /** Ready client whose token belongs to a DIFFERENT application than the env var. */
  function readyAs(appId: string) {
    return {
      user: { id: appId, tag: `MELO#${appId.slice(-4)}`, setPresence: () => undefined },
      guilds: { cache: new Map() }
    };
  }

  it('warns when the token belongs to a different application than DISCORD_CLIENT_ID', async () => {
    const rest = { get: async () => [], put: async () => [], delete: async () => ({}) };
    client = fakeClient();
    registerEvents({
      client: client as never,
      gateway: { manager: { on: () => undefined }, init: () => undefined } as never,
      ctx: {
        db,
        log: silentLog,
        config: { version: 't', publicUrl: 'https://e.test', applicationId: '999999999999999999' },
        engine: { subscribe: () => undefined }
      } as never
    } as EventDeps);

    await client.emit(Events.ClientReady, readyAs('111111111111111111'));

    // The warning must name the id the token really belongs to, because that is
    // the application whose commands Discord actually holds.
    expect((silentLog as unknown as { warn: ReturnType<typeof vi.fn> }).warn).toHaveBeenCalledWith(
      expect.objectContaining({
        tokenBelongsTo: '111111111111111111',
        DISCORD_CLIENT_ID: '999999999999999999'
      }),
      expect.stringContaining('does not match the bot token')
    );
  });

  it('registers commands to the TOKEN application, never the configured id', async () => {
    const calls: string[] = [];
    const rest = {
      get: async (route: string) => {
        calls.push(route);
        return [];
      },
      put: async (route: string) => {
        calls.push(route);
        return [];
      },
      delete: async () => ({})
    };
    client = fakeClient();
    registerEvents({
      client: client as never,
      gateway: { manager: { on: () => undefined }, init: () => undefined } as never,
      ctx: {
        db,
        log: silentLog,
        config: { version: 't', publicUrl: 'https://e.test', applicationId: '999999999999999999' },
        engine: { subscribe: () => undefined }
      } as never,
      rest: rest as never
    } as EventDeps);

    await client.emit(Events.ClientReady, readyAs('111111111111111111'));

    // A stale DISCORD_CLIENT_ID must not be able to register to the wrong app.
    expect(calls[0]).toBe('/applications/111111111111111111/commands');
    expect(calls.some((c) => c.includes('999999999999999999'))).toBe(false);
  });

  it('stays quiet when they match', async () => {
    const rest = { get: async () => [], put: async () => [], delete: async () => ({}) };
    client = fakeClient();
    const warn = vi.fn();
    registerEvents({
      client: client as never,
      gateway: { manager: { on: () => undefined }, init: () => undefined } as never,
      ctx: {
        db,
        log: { info: vi.fn(), warn, error: vi.fn(), debug: vi.fn() },
        config: { version: 't', publicUrl: 'https://e.test', applicationId: '111111111111111111' },
        engine: { subscribe: () => undefined }
      } as never,
      rest: rest as never
    } as EventDeps);

    await client.emit(Events.ClientReady, readyAs('111111111111111111'));
    expect(warn).not.toHaveBeenCalled();
  });
});
