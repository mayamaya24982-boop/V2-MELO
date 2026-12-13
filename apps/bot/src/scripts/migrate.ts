import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeloDatabase } from '@melo/db';
import { loadConfig, loadDotEnv } from '../config/env.js';

/** npm run db:migrate [--status] */
async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  const db = MeloDatabase.connect({
    connectionString: config.env.DATABASE_URL,
    ssl: config.env.DATABASE_SSL ? { rejectUnauthorized: false } : undefined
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
