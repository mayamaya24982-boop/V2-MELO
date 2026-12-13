import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SqlClient } from './client.js';

/**
 * Lightweight migration runner.
 * Files are applied in lexical order inside a transaction each, recorded in
 * `schema_migrations` with a checksum so drift is detected.
 */

export interface MigrationFile {
  id: string;
  sql: string;
  checksum: string;
}

export interface MigrationStatus {
  applied: string[];
  pending: string[];
  drifted: Array<{ id: string; expected: string; actual: string }>;
}

export function checksum(sql: string): string {
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n').trim()).digest('hex').slice(0, 16);
}

export async function loadMigrations(dir: string): Promise<MigrationFile[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const migrations: MigrationFile[] = [];
  for (const file of files) {
    const sql = await readFile(join(dir, file), 'utf8');
    migrations.push({ id: file.replace(/\.sql$/, ''), sql, checksum: checksum(sql) });
  }
  return migrations;
}

async function ensureTable(client: SqlClient): Promise<void> {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY,
    checksum TEXT,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  // tolerate older table without checksum
  await client.query('ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum TEXT').catch(() => undefined);
}

export async function getStatus(client: SqlClient, migrations: MigrationFile[]): Promise<MigrationStatus> {
  await ensureTable(client);
  const { rows } = await client.query<{ id: string; checksum: string | null }>('SELECT id, checksum FROM schema_migrations');
  const appliedMap = new Map(rows.map((r) => [r.id, r.checksum]));
  const pending: string[] = [];
  const drifted: MigrationStatus['drifted'] = [];
  for (const m of migrations) {
    const appliedChecksum = appliedMap.get(m.id);
    if (appliedChecksum === undefined) pending.push(m.id);
    else if (appliedChecksum && appliedChecksum !== m.checksum) {
      drifted.push({ id: m.id, expected: m.checksum, actual: appliedChecksum });
    }
  }
  return { applied: [...appliedMap.keys()], pending, drifted };
}

export interface MigrateResult extends MigrationStatus {
  appliedNow: string[];
}

export async function migrate(client: SqlClient, migrations: MigrationFile[], log: (msg: string) => void = () => {}): Promise<MigrateResult> {
  const status = await getStatus(client, migrations);
  if (status.drifted.length) {
    log(`⚠️  migration checksum drift detected: ${status.drifted.map((d) => d.id).join(', ')}`);
  }
  const appliedNow: string[] = [];
  for (const migration of migrations) {
    if (status.applied.includes(migration.id)) continue;
    log(`→ applying ${migration.id}`);
    await client.withTransaction(async (tx) => {
      await tx.query(migration.sql);
      await tx.query('INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET checksum = EXCLUDED.checksum', [
        migration.id,
        migration.checksum
      ]);
    });
    appliedNow.push(migration.id);
  }
  const finalStatus = await getStatus(client, migrations);
  return { ...finalStatus, appliedNow };
}
