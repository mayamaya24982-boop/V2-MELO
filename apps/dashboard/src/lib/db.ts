import { MeloDatabase } from '@melo/db';
import { getEnv } from './env';

/**
 * Dashboard database singleton.
 * Reused across hot reloads in dev to avoid connection storms.
 */
declare global {
  // eslint-disable-next-line no-var
  var __meloDb: MeloDatabase | undefined;
}

export function getDb(): MeloDatabase {
  if (globalThis.__meloDb) return globalThis.__meloDb;
  const env = getEnv();
  const db = MeloDatabase.connect(
    {
      connectionString: env.DATABASE_URL,
      ssl: env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
      maxConnections: 8
    },
    { maxTracks: env.MAX_PLAYLIST_TRACKS, maxPerUser: env.MAX_PLAYLISTS_PER_USER }
  );
  globalThis.__meloDb = db;
  return db;
}
