import type { MeloDatabase } from '@melo/db';
import { DEFAULT_SERVER_CONFIG } from '@melo/db';
import type { ServerConfigRecord } from '@melo/shared';
import type { Logger } from '../utils/logger.js';

/**
 * Guild configuration with a write-through cache. Config is read on every
 * command, so the cache keeps latency low while still reflecting updates
 * immediately (the update path rewrites the cache).
 */
export class GuildConfigService {
  private readonly cache = new Map<string, { config: ServerConfigRecord; at: number }>();

  private readonly ttlMs = 60_000;

  /**
   * The database failure has already been explained once at startup. Repeating
   * the raw driver message (`Invalid URL`) on every guild config read adds
   * noise without adding information, so log the first occurrence and then
   * stay quiet until a read succeeds again.
   */
  private failing = false;

  constructor(
    private readonly db: MeloDatabase,
    private readonly log: Logger
  ) {}

  async get(guildId: string): Promise<ServerConfigRecord> {
    const cached = this.cache.get(guildId);
    if (cached && Date.now() - cached.at < this.ttlMs) return cached.config;
    try {
      const config = await this.db.guilds.getConfig(guildId);
      this.cache.set(guildId, { config, at: Date.now() });
      if (this.failing) {
        this.failing = false;
        this.log.info({ guildId }, 'guild config reads recovered — using stored settings');
      }
      return config;
    } catch (error) {
      if (!this.failing) {
        this.failing = true;
        this.log.warn(
          {
            err: (error as Error).message,
            guildId,
            hint: /invalid url/i.test((error as Error).message)
              ? 'DATABASE_URL is unparseable, so settings cannot be stored or read. Fix the variable, then restart. Every guild is running on defaults until then.'
              : 'Falling back to built-in defaults for this and every guild until the database is reachable.'
          },
          'using default guild config (further failures are not logged)'
        );
      }
      return { ...DEFAULT_SERVER_CONFIG, guildId };
    }
  }

  async update(guildId: string, patch: Partial<ServerConfigRecord>): Promise<ServerConfigRecord> {
    const config = await this.db.guilds.updateConfig(guildId, patch);
    this.cache.set(guildId, { config, at: Date.now() });
    return config;
  }

  invalidate(guildId: string): void {
    this.cache.delete(guildId);
  }
}
