import { REST, Routes } from 'discord.js';
import { commands } from '../commands/index.js';
import { loadConfig, loadDotEnv } from '../config/env.js';

/**
 * Registers slash commands.
 *   npm run register:commands            → global (propagates in minutes)
 *   DISCORD_DEV_GUILD_ID=123 npm run ... → instant, guild-scoped
 */
async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  const body = commands.map((command) => command.data.toJSON());
  const rest = new REST({ version: '10' }).setToken(config.env.DISCORD_TOKEN);
  const guildId = config.env.DISCORD_DEV_GUILD_ID;
  const route = guildId ? Routes.applicationGuildCommands(config.env.DISCORD_CLIENT_ID, guildId) : Routes.applicationCommands(config.env.DISCORD_CLIENT_ID);
  console.log(`Registering ${body.length} commands ${guildId ? `to guild ${guildId}` : 'globally'}…`);
  const result = (await rest.put(route, { body })) as unknown[];
  console.log(`✅ Registered ${result.length} commands.`);
}

main().catch((error) => {
  console.error('Command registration failed:', error);
  process.exit(1);
});
