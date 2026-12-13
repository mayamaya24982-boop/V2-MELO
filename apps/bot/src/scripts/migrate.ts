import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeloDatabase } from '@melo/db';
import { loadDotEnv } from '../config/env.js';

/**
 * npm run db:migrate [--status]
 *
 * Deliberately does NOT call loadConfig(): migrations only need the database,
 * yet the full schema requires DISCORD_TOKEN. Validating Discord credentials
 * here would block provisioning the database before the bot is configured
 * (e.g. on Pterodactyl, where migrations often run first).
 */
function truthy(value: string | undefined): boolean {
  return value === 'true' || value === '1' || value === 'yes';
}

async function main(): Promise<void> {
  loadDotEnv();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set. Add it to the environment or .env before migrating.');
  }
  const db = MeloDatabase.connect({
    connectionString,
    ssl: truthy(process.env.DATABASE_SSL) ? { rejectUnauthorized: false } : undefined
  });
  const here = dirname(fileURLToPath(import.meta.url));
  const dir = process.env.MELO_MIGRATIONS_DIR ?? join(here, '../../../../database/migrations');
  if (process.argv.includes('--status')) {
    const status = await db.migrationStatus(dir);
    console.log('Applied:', status.applied.join(', ') || '(none)');
    console.log('Pending:', status.pending.join(', ') || '(none)');
    if (status.drifted.length) console.log('Drift:', status.drifted);
  } else {
    const result = await db.migrate(dir, (msg) => console.log(msg));
    console.log(result.appliedNow.length ? `Applied ${result.appliedNow.length} migration(s).` : 'Database is up to date.');
  }
  await db.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
