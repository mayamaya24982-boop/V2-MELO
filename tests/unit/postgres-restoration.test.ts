import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { MeloDatabase, fromQueryable } from '@melo/db';

/**
 * Verifies the PostgreSQL restoration claims with a real PostgreSQL engine
 * (PGlite runs actual Postgres, not a mock). Covers:
 *   - the schema applies cleanly
 *   - the repositories the bot depends on actually query it
 *   - `users.ensure` is idempotent, which is what the new GuildMemberAdd handler
 *     relies on so a re-join cannot violate the users primary key
 *   - guild upsert is idempotent, which is what GuildCreate relies on
 */

const SCHEMA = join(process.cwd(), 'database/migrations/0001_init.sql');

let pg: PGlite;
let db: MeloDatabase;

beforeAll(async () => {
  pg = await PGlite.create();
  await pg.exec(await readFile(SCHEMA, 'utf8'));
  db = await MeloDatabase.fromClient(await fromQueryable(pg));
});

afterAll(async () => {
  await pg.close();
});

describe('postgres schema', () => {
  it('creates the tables the bot writes to', async () => {
    const { rows } = await pg.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`
    );
    const names = rows.map((r) => r.table_name);
    for (const required of ['users', 'user_prefs', 'guilds', 'guild_configs', 'playlists', 'playlist_tracks']) {
      expect(names, `missing table ${required}`).toContain(required);
    }
    // 21 tables are created by 0001_init.sql; a partial apply would show fewer.
    expect(names.filter((n) => n !== 'schema_migrations').length).toBeGreaterThanOrEqual(20);
  });

  it('rejects a malformed insert rather than silently accepting it', async () => {
    // users.id is a snowflake string; inserting null must fail. This proves the
    // constraints are real, not that the connection merely answers queries.
    await expect(pg.query('INSERT INTO users (id) VALUES (NULL)')).rejects.toThrow();
  });
});

describe('users.ensure (drives GuildMemberAdd)', () => {
  it('creates a row for a new member', async () => {
    const user = await db.users.ensure('910000000000000001');
    expect(user.id).toBe('910000000000000001');
  });

  it('is idempotent so a re-join or duplicate gateway event cannot throw', async () => {
    const id = '910000000000000002';
    const first = await db.users.ensure(id);
    const second = await db.users.ensure(id);
    expect(second.id).toBe(first.id);
    const { rows } = await pg.query<{ count: string }>('SELECT count(*)::text AS count FROM users WHERE id = $1', [id]);
    expect(rows[0]!.count).toBe('1');
  });

  it('preserves an existing username when ensuring an existing member', async () => {
    const id = '910000000000000003';
    await db.users.upsert({ id, username: 'kept-name' });
    await db.users.ensure(id);
    const user = await db.users.get(id);
    expect(user?.username).toBe('kept-name');
  });
});

describe('guilds.upsert (drives GuildCreate)', () => {
  it('inserts then updates the same guild without duplicating it', async () => {
    const id = '920000000000000001';
    await db.guilds.upsert({ id, name: 'First Name', memberCount: 3 });
    await db.guilds.upsert({ id, name: 'Renamed', memberCount: 9 });

    const guild = await db.guilds.get(id);
    expect(guild?.name).toBe('Renamed');

    const { rows } = await pg.query<{ count: string }>('SELECT count(*)::text AS count FROM guilds WHERE id = $1', [id]);
    expect(rows[0]!.count).toBe('1');
  });

  it('gives a brand-new guild a usable config row', async () => {
    const id = '920000000000000002';
    await db.guilds.upsert({ id, name: 'Config Test' });
    const config = await db.guilds.getConfig(id);
    expect(config).toBeTruthy();
    // A fresh guild must have sane defaults, not nulls that crash a command later.
    expect(config.guildId).toBe(id);
    expect(Array.isArray(config.djRoleIds)).toBe(true);
    expect(typeof config.defaultVolume).toBe('number');
  });
});

describe('existing behaviour still works', () => {
  it('creates and reads a playlist for a real user', async () => {
    const owner = '910000000000000010';
    await db.users.upsert({ id: owner, username: 'owner' });
    const playlist = await db.playlists.create({ ownerId: owner, name: 'still works' });
    expect(playlist.name).toBe('still works');
    // detail() spreads the playlist record, so the id is top level.
    const detail = await db.playlists.detail(playlist.id, owner);
    expect(detail.id).toBe(playlist.id);
    expect(detail.isOwner).toBe(true);
    expect(detail.tracks).toEqual([]);
  });

  it('records a guild action log entry', async () => {
    const guildId = '920000000000000010';
    await db.guilds.upsert({ id: guildId, name: 'Log Guild' });
    await db.guilds.logAction({ guildId, actorId: null, action: 'test.action', detail: 'from unit test' });
    const actions = await db.guilds.recentActions(guildId, 5);
    expect(actions.some((a) => a.action === 'test.action')).toBe(true);
  });
});

/**
 * The connection itself. These use a mock SqlClient to prove error propagation
 * and transaction semantics, because a downed database must surface a clear
 * error rather than hanging a command.
 */
describe('connection error handling', () => {
  it('propagates a connection failure instead of returning empty rows', async () => {
    const broken = MeloDatabase.connect
      ? await MeloDatabase.fromClient({
          query: async () => {
            throw new Error('ECONNREFUSED 5432');
          },
          withTransaction: async () => {
            throw new Error('ECONNREFUSED 5432');
          }
        } as never)
      : null;
    expect(broken).toBeTruthy();
    await expect(broken!.users.ensure('1')).rejects.toThrow(/ECONNREFUSED/);
  });

  it('rolls back a failed transaction', async () => {
    const calls: string[] = [];
    const client = await fromQueryable({
      query: async (text: string) => {
        calls.push(text);
        if (text.includes('BOOM')) throw new Error('rolled back');
        return { rows: [], rowCount: 0 };
      }
    } as never);
    await expect(
      client.withTransaction(async (tx) => {
        await tx.query('SELECT 1');
        await tx.query('BOOM');
      })
    ).rejects.toThrow(/rolled back/);
    expect(calls).toContain('ROLLBACK');
  });
});
