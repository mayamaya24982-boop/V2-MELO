import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, GatewayIntentBits, Partials } from 'discord.js';
import { MeloDatabase } from '@melo/db';
import { MELO_VERSION } from '@melo/shared';
import { loadConfig, loadDotEnv } from './config/env.js';
import { createLogger, getLogger } from './utils/logger.js';
import { LavalinkGateway } from './music/lavalink-gateway.js';
import { UnavailableGateway } from './music/unavailable-gateway.js';
import { MusicEngine } from './music/engine.js';
import { DatabaseCollector } from './music/collector.js';
import { LyricsService, LrclibProvider } from './lyrics/service.js';
import { DiscoveryService } from './services/discovery.js';
import { GuildConfigService } from './services/guild-config.js';
import { PermissionGuard } from './services/permissions.js';
import { BridgeServer } from './services/bridge-server.js';
import { VoiceStatusService } from './services/voice-status.js';
import { PanelRouter } from './player/panel-handlers.js';
import { NowPlayingController } from './player/controller.js';
import { EmojiManager } from '@melo/shared';
import { registerEvents } from './events/handlers.js';
import type { CommandContext } from './commands/types.js';

/**
 * MELO bot entrypoint.
 *
 * Boot order matters: env → logger → database (migrations) → Discord client →
 * Lavalink → services → bridge server → events → login. Any fatal startup
 * problem is logged with actionable context before exit.
 */

const startedAt = Date.now();
const here = dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  const log = createLogger(config.env.LOG_LEVEL);
  log.info({ version: MELO_VERSION, env: config.env.NODE_ENV }, 'starting MELO');

  // ── Database ───────────────────────────────────────────────────────────
  const db = MeloDatabase.connect(
    {
      connectionString: config.env.DATABASE_URL,
      ssl: config.env.DATABASE_SSL ? { rejectUnauthorized: false } : undefined
    },
    { maxTracks: config.env.MAX_PLAYLIST_TRACKS, maxPerUser: config.env.MAX_PLAYLISTS_PER_USER }
  );
  const migrationsDir = process.env.MELO_MIGRATIONS_DIR ?? join(here, '../../../database/migrations');
  try {
    const result = await db.migrate(migrationsDir, (msg) => log.info(msg));
    log.info({ applied: result.appliedNow, pending: result.pending.length }, 'database ready');
  } catch (error) {
    // A migration failure used to log `{"err":"Invalid URL"}` and carry on, which
    // is both unactionable and misleading: the bot reports "ready" while every
    // database-backed feature is dead. Say what broke, where to fix it, and make
    // the degraded state explicit.
    const message = (error as Error).message;
    log.error(
      {
        err: message,
        hint: /invalid url/i.test(message)
          ? 'DATABASE_URL cannot be parsed — check the port is a single number (e.g. :5432) and not duplicated.'
          : /ENOTFOUND|EAI_AGAIN/i.test(message)
            ? 'The database hostname does not resolve from this server. Check DNS and that the host is public.'
            : /ECONNREFUSED/i.test(message)
              ? 'The host resolved but refused the connection. Check the port and that Postgres allows remote connections.'
              : /password authentication failed|SASL|28P01/i.test(message)
                ? 'The credentials were rejected. Re-copy DATABASE_URL, percent-encoding any special characters in the password.'
                : /timeout|ETIMEDOUT/i.test(message)
                  ? 'The connection timed out. The host is likely firewalled from this node.'
                  : undefined
      },
      'DATABASE UNAVAILABLE — the bot will start, but favourites, playlists, history and settings will not work until DATABASE_URL is fixed'
    );
  }

  // ── Discord ────────────────────────────────────────────────────────────
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages
    ],
    partials: [Partials.Channel]
  });

  // ── Lavalink ───────────────────────────────────────────────────────────
  // A malformed node config used to throw out of the LavalinkNode constructor
  // and exit the process, taking every non-music command down with it. Report
  // the faults and start without audio instead.
  for (const problem of config.lavalinkProblems) {
    log.error({ hint: problem }, 'LAVALINK CONFIG PROBLEM');
  }

  const gateway: LavalinkGateway | UnavailableGateway = config.lavalinkNodes.length === 0
    ? new UnavailableGateway('No usable Lavalink node was configured.')
    : new LavalinkGateway(client, getLogger('lavalink'), {
        nodes: config.lavalinkNodes,
        defaultSearchSource: config.env.DEFAULT_SEARCH_SOURCE,
        spotify: config.env.SPOTIFY_CLIENT_ID ? { clientId: config.env.SPOTIFY_CLIENT_ID, clientSecret: config.env.SPOTIFY_CLIENT_SECRET } : null
      });

  if (gateway instanceof UnavailableGateway) {
    log.error(
      { hint: 'Fix LAVALINK_HOST, LAVALINK_PORT, LAVALINK_PASSWORD and LAVALINK_SECURE in the panel, then restart. Music is disabled until then; every other command works.' },
      'AUDIO DISABLED — the bot is running without a Lavalink node'
    );
  }

  const collector = new DatabaseCollector(db, gateway, getLogger('collector'));
  const engine = new MusicEngine({
    gateway,
    collector,
    playlists: db.playlists,
    limits: {
      maxQueueSize: config.env.MAX_QUEUE_SIZE,
      maxVolume: config.env.MAX_VOLUME,
      defaultVolume: config.env.DEFAULT_VOLUME
    }
    // realtime listener is attached by the bridge server once it is listening
  });

  const guildConfigs = new GuildConfigService(db, getLogger('guild-config'));
  const permissions = new PermissionGuard(guildConfigs, async (guildId, userId) => {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return null;
    const member = await guild.members.fetch(userId).catch(() => null);
    return member;
  });
  const lyricsProvider = new LrclibProvider(config.env.LYRICS_PROVIDER_URL, config.env.LYRICS_SEARCH_TIMEOUT_MS, getLogger('lyrics'));
  const lyrics = new LyricsService(
    lyricsProvider,
    {
      get: (key) => db.cache.getLyrics(key),
      set: (key, payload, provider) => db.cache.setLyrics(key, payload, provider)
    },
    getLogger('lyrics')
  );
  const discovery = new DiscoveryService(db, gateway, getLogger('discovery'));
  const emoji = EmojiManager.forGuild(null);

  const ctx: CommandContext = {
    engine,
    gateway,
    db,
    lyrics,
    discovery,
    guildConfigs,
    permissions,
    panels: undefined as unknown as PanelRouter,
    controller: undefined as unknown as NowPlayingController,
    emoji,
    log: getLogger('commands'),
    config: {
      defaultSearchSource: config.env.DEFAULT_SEARCH_SOURCE,
      applicationId: config.env.DISCORD_CLIENT_ID,
      maxUploadBytes: config.maxUploadBytes,
      ownerIds: config.ownerIds,
      publicUrl: config.env.PUBLIC_URL,
      version: MELO_VERSION,
      startedAt
    }
  };

  ctx.controller = new NowPlayingController({
    client,
    engine,
    db,
    emojiFor: () => emoji,
    log: getLogger('controller')
  });

  ctx.panels = new PanelRouter({
    engine,
    db,
    lyrics,
    configService: guildConfigs,
    permissions,
    log: getLogger('panels'),
    emojiFor: () => emoji,
    controller: ctx.controller
  });

  // Discord voice payloads must be forwarded to Lavalink raw
  client.on('raw', (packet: { t?: string; d?: unknown }) => {
    if (packet.t === 'VOICE_STATE_UPDATE' || packet.t === 'VOICE_SERVER_UPDATE') {
      if (gateway instanceof LavalinkGateway) gateway.sendRaw(packet.d);
    }
  });

  registerEvents({
    client,
    gateway,
    ctx,
    controller: ctx.controller,
    // The client's REST instance is already authenticated and rate-limit aware,
    // so command sync reuses it instead of building a second REST client.
    rest: client.rest as unknown as import('./services/command-sync.js').CommandRest,
    devGuildId: config.env.DISCORD_DEV_GUILD_ID
  });

  // keep voice channel status in sync with the real player state
  const statusTicker = setInterval(async () => {
    for (const session of engine.listSessions()) {
      const snapshot = await engine.snapshot(session.guildId).catch(() => null);
      if (snapshot?.voiceChannelId && snapshot.current) {
        await voiceStatus.apply(snapshot).catch(() => undefined);
      }
    }
  }, 20_000);
  statusTicker.unref();

  const voiceStatus = new VoiceStatusService(client, getLogger('voice-status'));

  const bridge = new BridgeServer({
    engine,
    gateway,
    db,
    client,
    log: getLogger('bridge'),
    secret: config.env.BOT_BRIDGE_SECRET,
    version: MELO_VERSION,
    startedAt,
    publicUrl: config.env.PUBLIC_URL,
    permissions,
    voiceStatus
  });
  try {
    await bridge.start(config.env.BOT_HTTP_PORT);
  } catch (error) {
    log.error({ err: (error as Error).message, port: config.env.BOT_HTTP_PORT }, 'bridge server failed to start');
  }

  await client.login(config.env.DISCORD_TOKEN);
  log.info('logged into Discord');

  // ── Housekeeping + graceful shutdown ──────────────────────────────────
  const housekeeping = setInterval(async () => {
    await db.cache.prune().catch(() => undefined);
    for (const session of engine.listSessions()) {
      await engine.persistSession(session.guildId).catch(() => undefined);
    }
  }, 5 * 60_000);
  housekeeping.unref();

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info({ signal }, 'graceful shutdown started');
    clearInterval(housekeeping);
    clearInterval(statusTicker);
    try {
      for (const session of engine.listSessions()) {
        await engine.persistSession(session.guildId).catch(() => undefined);
      }
      await bridge.stop();
      if (gateway instanceof LavalinkGateway) {
        const nodes = gateway.manager.nodeManager as unknown as { disconnectAll?: (reason: string) => void };
        if (typeof nodes.disconnectAll === 'function') nodes.disconnectAll('shutdown');
      }
      await client.destroy();
      await db.close();
    } catch (error) {
      log.warn({ err: (error as Error).message }, 'error during shutdown');
    }
    log.info('shutdown complete');
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  process.on('unhandledRejection', (reason) => {
    log.error({ err: String(reason) }, 'unhandled rejection');
  });
  process.on('uncaughtException', (error) => {
    log.error({ err: error.message, stack: error.stack }, 'uncaught exception');
  });
}

main().catch((error) => {
  console.error('Fatal startup error:', error);
  process.exit(1);
});
