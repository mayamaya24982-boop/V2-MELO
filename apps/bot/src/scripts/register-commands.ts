import { REST } from 'discord.js';
import { commands } from '../commands/index.js';
import { loadConfig, loadDotEnv } from '../config/env.js';
import { syncGlobalCommands } from '../services/command-sync.js';

/**
 * Manual command sync.
 *
 * The bot now reconciles global commands automatically on every boot (see
 * services/command-sync.ts and the ClientReady handler), so this script is only
 * needed when you deliberately want to push definitions without restarting.
 *
 * It calls the same code path as the bot, so the two can never disagree about
 * what should be registered.
 *
 *   npm run register:commands              → global
 *   DISCORD_DEV_GUILD_ID=123 npm run ...   → also register in that guild, instantly
 */
async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  const rest = new REST({ version: '10' }).setToken(config.env.DISCORD_TOKEN);

  const { createLogger } = await import('../utils/logger.js');
  const log = createLogger(config.env.LOG_LEVEL);

  const result = await syncGlobalCommands({
    clientId: config.env.DISCORD_CLIENT_ID,
    commands,
    devGuildId: config.env.DISCORD_DEV_GUILD_ID || undefined,
    log,
    rest
  });

  if (result.unchanged) {
    console.log(`✅ Discord is already up to date with ${result.registered} commands — nothing to send.`);
  } else {
    console.log(`✅ Synchronised ${result.registered} commands.`);
    if (result.created.length) console.log(`   created: ${result.created.join(', ')}`);
    if (result.updated.length) console.log(`   updated: ${result.updated.join(', ')}`);
    if (result.removed.length) console.log(`   removed: ${result.removed.join(', ')}`);
  }
  if (result.devGuildRegistered) {
    console.log(`   dev guild: ${result.devGuildRegistered} commands (instant, test only)`);
  }
}

main().catch((error) => {
  console.error('Command registration failed:', error);
  process.exit(1);
});
