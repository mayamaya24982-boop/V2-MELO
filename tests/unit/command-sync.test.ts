import { describe, expect, it, vi } from 'vitest';
import {
  diffCommandSets,
  hashCommand,
  stableStringify,
  syncGlobalCommands,
  withRetries,
  type CommandDefinition,
  type CommandRest
} from '../../apps/bot/src/services/command-sync.js';

const silentLog = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  debug: () => undefined
} as never;

function command(name: string, description = 'desc', extra: Record<string, unknown> = {}): CommandDefinition {
  // Mirrors the real registry: the payload lives on `.data`.
  return {
    data: { toJSON: () => ({ name, description, type: 1, ...extra }) }
  };
}

/** A REST double that records every call and replays scripted responses. */
function fakeRest(script: {
  current?: Array<Record<string, unknown>>;
  failFirstGet?: unknown;
}): { rest: CommandRest; calls: string[] } {
  const calls: string[] = [];
  let getCount = 0;
  const rest: CommandRest = {
    get: async (route) => {
      calls.push(`GET ${route}`);
      getCount += 1;
      if (script.failFirstGet && getCount === 1) throw script.failFirstGet;
      return script.current ?? [];
    },
    put: async (route, options) => {
      calls.push(`PUT ${route}`);
      // Discord returns the array of commands it now holds on this route, so the
      // double must echo the body it was given rather than a fixed [].
      const body = options.body;
      return Array.isArray(body) ? body.map((entry, i) => ({ ...(entry as object), id: `id-${i}` })) : [];
    },
    delete: async (route) => {
      calls.push(`DELETE ${route}`);
      return {};
    }
  };
  return { rest, calls };
}

describe('stableStringify / hashCommand', () => {
  it('ignores property order but preserves array order', () => {
    expect(stableStringify({ a: 1, b: 2 })).toBe(stableStringify({ b: 2, a: 1 }));
    expect(stableStringify(['x', 'y'])).not.toBe(stableStringify(['y', 'x']));
  });

  it('drops undefined so an absent key does not change the hash', () => {
    expect(hashCommand({ name: 'a', description: undefined })).toBe(hashCommand({ name: 'a' }));
  });

  it('changes when a field actually changes', () => {
    expect(hashCommand({ name: 'a', description: 'x' })).not.toBe(hashCommand({ name: 'a', description: 'y' }));
  });
});

describe('diffCommandSets', () => {
  it('detects creates, updates and removals', () => {
    const local = [command('play', 'Play a song'), command('newcmd', 'brand new')];
    const remote = [
      { name: 'play', description: 'Play a song', type: 1, id: '1', application_id: 'app', version: '9' },
      { name: 'oldcmd', description: 'removed from code', type: 1, id: '2' }
    ];
    const diff = diffCommandSets(local, remote);
    expect(diff.created).toEqual(['newcmd']);
    expect(diff.updated).toEqual([]);
    expect(diff.removed).toEqual(['oldcmd']);
    expect(diff.unchanged).toEqual(['play']);
  });

  it('treats a changed description as an update', () => {
    const local = [command('play', 'Play a song')];
    const remote = [{ name: 'play', description: 'old text', type: 1, id: '1' }];
    expect(diffCommandSets(local, remote).updated).toEqual(['play']);
  });

  it('ignores Discord server-side fields such as id and version', () => {
    const local = [command('play', 'Play a song')];
    const remote = [{ name: 'play', description: 'Play a song', type: 1, id: '99', application_id: 'x', version: '123456789' }];
    // If id/version leaked into the comparison this would report an update.
    expect(diffCommandSets(local, remote).unchanged).toEqual(['play']);
  });
});

describe('syncGlobalCommands', () => {
  it('issues no write when Discord already matches, so a restart costs one GET', async () => {
    const { rest, calls } = fakeRest({
      current: [
        { name: 'play', description: 'd', type: 1, id: '1' },
        { name: 'skip', description: 'd', type: 1, id: '2' }
      ]
    });
    const result = await syncGlobalCommands({
      clientId: 'app', commands: [command('play', 'd'), command('skip', 'd')], log: silentLog, rest
    });
    expect(result.unchanged).toBe(true);
    expect(calls).toEqual(['GET /applications/app/commands']);
  });

  it('performs one bulk PUT for additions and then deletes the stale command', async () => {
    const { rest, calls } = fakeRest({ current: [{ name: 'gone', description: 'd', type: 1, id: 'old-1' }] });
    const result = await syncGlobalCommands({
      clientId: 'app', commands: [command('play')], log: silentLog, rest
    });
    expect(result.created).toEqual(['play']);
    expect(result.removed).toEqual(['gone']);
    // One GET, one PUT for everything, one DELETE per stale command.
    expect(calls).toEqual([
      'GET /applications/app/commands',
      'PUT /applications/app/commands',
      'DELETE /applications/app/commands/old-1'
    ]);
  });

  it('does not duplicate registrations when run twice (idempotent second pass)', async () => {
    const { rest, calls } = fakeRest({ current: [] });
    await syncGlobalCommands({ clientId: 'app', commands: [command('play')], log: silentLog, rest });
    const firstPass = calls.filter((c) => c.startsWith('PUT')).length;
    calls.length = 0;
    // Second run: Discord now reports the command that the PUT created.
    const second = fakeRest({ current: [{ name: 'play', description: 'desc', type: 1, id: '1' }] });
    const result = await syncGlobalCommands({
      clientId: 'app', commands: [command('play')], log: silentLog, rest: second.rest
    });
    expect(firstPass).toBe(1);
    expect(result.unchanged).toBe(true);
    expect(second.calls.filter((c) => c.startsWith('PUT')).length).toBe(0);
  });

  it('retries a rate limit using Discord retryAfter instead of failing', async () => {
    const { rest, calls } = fakeRest({
      current: [],
      failFirstGet: Object.assign(new Error('rate limited'), { status: 429, retryAfter: 1200 })
    });
    const sleep = vi.fn().mockResolvedValue(undefined);
    await syncGlobalCommands({ clientId: 'app', commands: [command('play')], log: silentLog, rest, sleep });
    expect(sleep).toHaveBeenCalledWith(1200);
    expect(calls.filter((c) => c === 'GET /applications/app/commands')).toHaveLength(2);
  });

  it('registers the dev guild additively without touching global routing', async () => {
    const { rest, calls } = fakeRest({ current: [] });
    const result = await syncGlobalCommands({
      clientId: 'app', commands: [command('play')], log: silentLog, rest, devGuildId: 'guild-1'
    });
    expect(result.devGuildRegistered).toBe(1);
    expect(calls).toContain('PUT /applications/app/guilds/guild-1/commands');
    expect(calls).toContain('PUT /applications/app/commands');
  });
});

describe('withRetries', () => {
  const base = { maxRetries: 3, baseDelayMs: 10, sleep: async () => undefined, log: silentLog };

  it('does not retry a 401 — a bad token will not fix itself', async () => {
    const operation = vi.fn().mockRejectedValue(Object.assign(new Error('401'), { status: 401 }));
    await expect(withRetries(operation, { ...base, label: 'x' })).rejects.toThrow('401');
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('retries a 500 up to the limit and then throws', async () => {
    const operation = vi.fn().mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    await expect(withRetries(operation, { ...base, label: 'x' })).rejects.toThrow('boom');
    expect(operation).toHaveBeenCalledTimes(4); // first try + 3 retries
  });

  it('succeeds on a later attempt', async () => {
    const operation = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('503'), { status: 503 }))
      .mockResolvedValue('ok');
    await expect(withRetries(operation, { ...base, label: 'x' })).resolves.toBe('ok');
    expect(operation).toHaveBeenCalledTimes(2);
  });
});

describe('syncGlobalCommands against the real command registry', () => {
  it('serialises every real command and finds nothing missing on a fresh application', async () => {
    const { commands } = await import('../../apps/bot/src/commands/index.js');
    expect(commands.length).toBeGreaterThan(30);

    // Every definition must serialise to a valid Discord payload, otherwise the
    // bulk PUT is rejected as a whole and NO command appears.
    const payloads = commands.map((c) => c.data.toJSON() as Record<string, unknown>);
    for (const payload of payloads) {
      expect(typeof payload.name).toBe('string');
      expect(String(payload.name)).toMatch(/^[\w-]{1,32}$/);
      expect(typeof payload.description).toBe('string');
      expect(String(payload.description).length).toBeGreaterThan(0);
      expect(payload.type).toBe(1);
    }

    // Names must be unique or Discord keeps only the last one.
    const names = payloads.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);

    const { rest, calls } = fakeRest({ current: [] });
    const result = await syncGlobalCommands({
      clientId: 'app', commands, log: silentLog, rest
    });
    expect(result.created).toHaveLength(commands.length);
    expect(result.unchanged).toBe(false);
    // Exactly one GET and one PUT, no matter how many commands exist.
    expect(calls).toEqual(['GET /applications/app/commands', 'PUT /applications/app/commands']);
  });

  it('reports no change when Discord already holds every real command', async () => {
    const { commands } = await import('../../apps/bot/src/commands/index.js');
    const current = commands.map((c, i) => ({
      ...(c.data.toJSON() as Record<string, unknown>),
      id: `id-${i}`,
      application_id: 'app',
      version: '1234567890'
    }));
    const { rest, calls } = fakeRest({ current });
    const result = await syncGlobalCommands({ clientId: 'app', commands, log: silentLog, rest });
    expect(result.unchanged).toBe(true);
    expect(result.updated).toEqual([]);
    expect(result.removed).toEqual([]);
    expect(calls).toEqual(['GET /applications/app/commands']);
  });
});

describe('validateCommandPayloads', () => {
  it('rejects a duplicate name, which Discord would silently collapse', async () => {
    const { validateCommandPayloads } = await import('../../apps/bot/src/services/command-sync.js');
    expect(() =>
      validateCommandPayloads([
        { name: 'play', description: 'a', type: 1 },
        { name: 'play', description: 'b', type: 1 }
      ])
    ).toThrow(/Duplicate command name/);
  });

  it('rejects an invalid name or description before spending a request', async () => {
    const { validateCommandPayloads } = await import('../../apps/bot/src/services/command-sync.js');
    expect(() => validateCommandPayloads([{ name: 'has space', description: 'x', type: 1 }])).toThrow(/Invalid command name/);
    expect(() => validateCommandPayloads([{ name: 'ok', description: '', type: 1 }])).toThrow(/description/);
    expect(() => validateCommandPayloads([{ name: 'ok', description: 'x'.repeat(101), type: 1 }])).toThrow(/description/);
  });

  it('does not send a request when validation fails', async () => {
    const { rest, calls } = fakeRest({ current: [] });
    await expect(
      syncGlobalCommands({
        clientId: 'app',
        commands: [
          { data: { toJSON: () => ({ name: 'bad name', description: 'x', type: 1 }) } }
        ],
        log: silentLog,
        rest
      })
    ).rejects.toThrow(/Invalid command name/);
    // Not even the GET should have happened — validation runs first.
    expect(calls).toEqual([]);
  });
});
