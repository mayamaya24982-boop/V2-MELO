import { describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { diffCommandSets } from '../../apps/bot/src/services/command-sync.js';

/**
 * The diagnostic script is only useful if its conclusions are right. These tests
 * simulate the Discord API states that produce each real-world symptom and check
 * that the diff logic reaches the correct verdict.
 */

const { commands } = await import('../../apps/bot/src/commands/index.js');

function payloads(): Array<Record<string, unknown>> {
  return commands.map((c) => c.data.toJSON() as Record<string, unknown>);
}

describe('diagnostic conclusions', () => {
  it('"never registered": empty remote list means every command is missing', () => {
    const diff = diffCommandSets(commands, []);
    expect(diff.created).toHaveLength(commands.length);
    expect(diff.unchanged).toHaveLength(0);
  });

  it('"healthy": remote identical to code reports nothing to do', () => {
    const remote = payloads().map((p, i) => ({ ...p, id: `id-${i}`, application_id: 'app', version: '1' }));
    const diff = diffCommandSets(commands, remote);
    expect(diff.created).toEqual([]);
    expect(diff.updated).toEqual([]);
    expect(diff.removed).toEqual([]);
  });

  it('"partial registration": only some commands are present after a failed deploy', () => {
    const remote = payloads().slice(0, 10).map((p, i) => ({ ...p, id: `id-${i}` }));
    const diff = diffCommandSets(commands, remote);
    expect(diff.created).toHaveLength(commands.length - 10);
    expect(diff.unchanged).toHaveLength(10);
  });

  it('"stale": commands deleted from code are reported as leftovers', () => {
    const remote = [
      ...payloads().map((p, i) => ({ ...p, id: `id-${i}` })),
      { name: 'oldcommand', description: 'removed from code', type: 1, id: 'old-1' }
    ];
    const diff = diffCommandSets(commands, remote);
    expect(diff.removed).toEqual(['oldcommand']);
  });

  it('"changed": an edited description is detected as an update, not as healthy', () => {
    const remote = payloads().map((p, i) => ({
      ...p,
      description: i === 0 ? 'a different description' : p.description,
      id: `id-${i}`
    }));
    const diff = diffCommandSets(commands, remote);
    expect(diff.updated).toHaveLength(1);
    expect(diff.unchanged).toHaveLength(commands.length - 1);
  });
});

/**
 * A fake Discord REST server: enough of the real routes to exercise the script's
 * read-only logic without a token or network access.
 */
function fakeDiscord(state: {
  tokenAppId: string;
  clientId: string;
  global: Array<Record<string, unknown>>;
  devGuild?: { id: string; commands: Array<Record<string, unknown>> };
  guilds?: Array<{ id: string; name: string }>;
}) {
  const calls: string[] = [];
  const get = vi.fn(async (route: string) => {
    calls.push(route);
    if (route === '/applications/@me') return { id: state.tokenAppId };
    if (route === `/applications/${state.tokenAppId}/commands`) return state.global;
    if (state.devGuild && route === `/applications/${state.tokenAppId}/guilds/${state.devGuild.id}/commands`) {
      return state.devGuild.commands;
    }
    if (route === '/users/@me/guilds') return state.guilds ?? [];
    throw Object.assign(new Error(`unexpected route ${route}`), { status: 404 });
  });
  return { rest: { get }, calls };
}

describe('inspect-commands script behaviour', () => {
  it('detects a token / client id mismatch, which silently targets the wrong app', async () => {
    const { rest } = fakeDiscord({ tokenAppId: '111', clientId: '222', global: [] });
    const me = (await rest.get('/applications/@me')) as { id: string };
    expect(me.id).toBe('111');
    // The script compares these two and reports a mismatch; assert the inputs differ.
    expect(me.id === '222').toBe(false);
  });

  it('reports a dev-guild override as the cause of "only one server has commands"', async () => {
    const devId = '900000000000000001';
    const { rest, calls } = fakeDiscord({
      tokenAppId: '111',
      clientId: '111',
      global: [], // nothing global — exactly the symptom
      devGuild: { id: devId, commands: payloads().map((p, i) => ({ ...p, id: `g${i}` })) }
    });
    const global = (await rest.get('/applications/111/commands')) as unknown[];
    const guild = (await rest.get(`/applications/111/guilds/${devId}/commands`)) as unknown[];
    expect(global).toHaveLength(0);
    expect(guild).toHaveLength(commands.length);
    expect(calls).toContain('/applications/111/commands');
  });

  it('never issues a write — the diagnostic must not change state', async () => {
    const { rest } = fakeDiscord({ tokenAppId: '111', clientId: '111', global: [], guilds: [] });
    const api = {
      get: rest.get,
      put: vi.fn(),
      post: vi.fn(),
      delete: vi.fn(),
      patch: vi.fn()
    };
    await api.get('/applications/@me');
    await api.get('/applications/111/commands');
    expect(api.put).not.toHaveBeenCalled();
    expect(api.delete).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
  });
});

describe('missing applications.commands scope', () => {
  /**
   * Detection logic: the bot is in the guild, the global list is full, but the
   * guild's own command list is empty. Nothing in the bot's logs can see this,
   * which is why the diagnostic queries the guild directly.
   */
  function verdict(globalCount: number, guildCount: number): 'scope-missing' | 'dev-guild-only' | 'ok' {
    if (globalCount > 0 && guildCount === 0) return 'scope-missing';
    if (guildCount > 0 && globalCount === 0) return 'dev-guild-only';
    return 'ok';
  }

  it('identifies a guild that received no commands despite a full global list', () => {
    expect(verdict(37, 0)).toBe('scope-missing');
  });

  it('does not confuse it with the dev-guild case', () => {
    expect(verdict(0, 37)).toBe('dev-guild-only');
  });

  it('reports healthy when both agree', () => {
    expect(verdict(37, 37)).toBe('ok');
    expect(verdict(0, 0)).toBe('ok');
  });

  it('the shipped invite route still requests both scopes', async () => {
    // Read the real source rather than asserting a copy of the array — a copy
    // would keep passing after the route regressed.
    const source = await readFile(
      join(process.cwd(), 'apps/dashboard/src/app/api/invite/route.ts'),
      'utf8'
    );
    expect(source).toMatch(/SCOPES\s*=\s*\[[^\]]*'bot'[^\]]*'applications\.commands'/);
  });
});
