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
      return config;
    } catch (error) {
      this.log.warn({ err: (error as Error).message, guildId }, 'using default guild config');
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
