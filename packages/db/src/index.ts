import { PgSqlClient, type SqlClient, type PgClientOptions } from './client.js';
import { migrate, loadMigrations, getStatus, type MigrateResult, type MigrationStatus } from './migrate.js';
import { UsersRepository, avatarUrl } from './repositories/users.js';
import { GuildsRepository, DEFAULT_SERVER_CONFIG } from './repositories/guilds.js';
import { PlaylistsRepository } from './repositories/playlists.js';
import {
  MusicRepository,
  ControllerMessagesRepository,
  PresetsRepository,
  SessionStoreRepository,
  CacheRepository,
  DashboardSessionsRepository
} from './repositories/music.js';
import pg from 'pg';

export * from './client.js';
export * from './migrate.js';
export * from './sql.js';
export * from './repositories/users.js';
export * from './repositories/guilds.js';
export * from './repositories/playlists.js';
export * from './repositories/music.js';

export interface DatabaseOptions {
  connectionString: string;
  ssl?: PgClientOptions['ssl'];
  migrationsDir?: string;
  maxConnections?: number;
}

/**
 * Database facade. Every repository is constructed from one SqlClient so the
 * whole data layer can be swapped for PGlite in tests.
 */
export class MeloDatabase {
  readonly sql: SqlClient;

  readonly users: UsersRepository;

  readonly guilds: GuildsRepository;

  readonly playlists: PlaylistsRepository;

  readonly music: MusicRepository;

  readonly controllers: ControllerMessagesRepository;

  readonly presets: PresetsRepository;

  readonly sessions: SessionStoreRepository;

  readonly cache: CacheRepository;

  readonly dashboardSessions: DashboardSessionsRepository;

  private readonly pool: pg.Pool | null;

  constructor(sql: SqlClient, pool: pg.Pool | null = null, limits?: { maxTracks: number; maxPerUser: number }) {
    this.sql = sql;
    this.pool = pool;
    this.users = new UsersRepository(sql);
    this.guilds = new GuildsRepository(sql);
    this.playlists = new PlaylistsRepository(sql, limits);
    this.music = new MusicRepository(sql);
    this.controllers = new ControllerMessagesRepository(sql);
    this.presets = new PresetsRepository(sql);
    this.sessions = new SessionStoreRepository(sql);
    this.cache = new CacheRepository(sql);
    this.dashboardSessions = new DashboardSessionsRepository(sql);
  }

  static connect(options: DatabaseOptions, limits?: { maxTracks: number; maxPerUser: number }): MeloDatabase {
    const pool = new pg.Pool({
      connectionString: options.connectionString,
      ssl: options.ssl,
      max: options.maxConnections ?? 10,
      application_name: 'melo'
    });
    return new MeloDatabase(new PgSqlClient(pool), pool, limits);
  }

  static async fromClient(sql: SqlClient, limits?: { maxTracks: number; maxPerUser: number }): Promise<MeloDatabase> {
    return new MeloDatabase(sql, null, limits);
  }

  async migrate(migrationsDir: string, log?: (msg: string) => void): Promise<MigrateResult> {
    const migrations = await loadMigrations(migrationsDir);
    return migrate(this.sql, migrations, log);
  }

  async migrationStatus(migrationsDir: string): Promise<MigrationStatus> {
    const migrations = await loadMigrations(migrationsDir);
    return getStatus(this.sql, migrations);
  }

  async healthcheck(): Promise<{ connected: boolean; latencyMs: number | null }> {
    const start = performance.now();
    try {
      await this.sql.query('SELECT 1');
      return { connected: true, latencyMs: Math.round(performance.now() - start) };
    } catch {
      return { connected: false, latencyMs: null };
    }
  }

  async close(): Promise<void> {
    if (this.pool) await this.pool.end();
  }
}

export { avatarUrl, DEFAULT_SERVER_CONFIG };
