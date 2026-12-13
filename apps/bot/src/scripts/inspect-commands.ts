#!/usr/bin/env node
/**
 * Slash-command diagnostic.
 *
 * Run it on the server where the bot runs (or anywhere with the same env):
 *
 *   node apps/bot/dist/scripts/inspect-commands.js        # after `npm run build`
 *   npx tsx apps/bot/src/scripts/inspect-commands.ts      # from source
 *
 * It answers one question: what does DISCORD actually hold for this application,
 * and does it match the code? That removes all guesswork from "commands are not
 * showing up", because every cause looks identical from inside Discord.
 *
 * It only READS. It never registers, deletes or modifies anything.
 *
 * Note: the console in Pterodactyl runs the bot process, not commands. This has
 * to be run as a scheduled task or over SSH, not typed into the console.
 */
import { REST, Routes } from 'discord.js';
import { commands } from '../commands/index.js';
import { loadConfig, loadDotEnv } from '../config/env.js';
import { diffCommandSets } from '../services/command-sync.js';

async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  const { DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_DEV_GUILD_ID } = config.env;

  const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);

  // The token, not the env var, is the source of truth for the application id.
  // A mismatch here is a classic cause of "commands register to the wrong app".
  let tokenAppId: string | null = null;
  try {
    const me = (await rest.get(Routes.currentApplication())) as { id?: string };
    tokenAppId = me?.id ?? null;
  } catch (error) {
    // Distinguish a bad credential from an unreachable API. Conflating the two
    // sends people to regenerate a token when the real fault is DNS or egress,
    // which is exactly what happens on a locked-down node.
    const status = (error as { status?: number }).status;
    if (status === 401) {
      console.error('✗ Discord rejected the token (401 Unauthorized).');
      console.error('  Regenerate it in the Developer Portal → Bot → Reset Token, update DISCORD_TOKEN, restart.');
    } else if (status === 403) {
      console.error('✗ Token is valid but not permitted for this application (403).');
      console.error('  Check you copied the BOT token, not the OAuth2 client secret.');
    } else if (status === undefined) {
      console.error('✗ Could not reach the Discord API:', (error as Error).message);
      console.error('  This is a network problem, not a token problem. Check outbound HTTPS');
      console.error('  (443) from this server, DNS, and any firewall or egress rules on the node.');
    } else {
      console.error(`✗ Discord returned HTTP ${status}:`, (error as Error).message);
    }
    process.exitCode = 1;
    return;
  }

  console.log('── identity ─────────────────────────────────────────────');
  console.log('  token belongs to application :', tokenAppId);
  console.log('  DISCORD_CLIENT_ID is         :', DISCORD_CLIENT_ID);
  console.log(
    tokenAppId === DISCORD_CLIENT_ID
      ? '  ✓ they match'
      : `  ✗ MISMATCH. Commands and the invite link would target different applications.\n` +
        `    Set DISCORD_CLIENT_ID=${tokenAppId} and restart the bot.`
  );

  console.log('\n── global commands (these are what every server inherits) ─');
  let global: Array<Record<string, unknown>> = [];
  try {
    global = (await rest.get(Routes.applicationCommands(tokenAppId!))) as Array<Record<string, unknown>>;
  } catch (error) {
    console.error('  ✗ could not read global commands:', (error as Error).message);
  }
  console.log(`  registered globally: ${global.length}`);

  const diff = diffCommandSets(commands, global);
  console.log(`  in code: ${commands.length}`);
  if (diff.created.length) console.log(`  ✗ missing from Discord (${diff.created.length}):`, diff.created.join(', '));
  if (diff.updated.length) console.log(`  ! different definition (${diff.updated.length}):`, diff.updated.join(', '));
  if (diff.removed.length) console.log(`  ! stale, no longer in code (${diff.removed.length}):`, diff.removed.join(', '));
  if (!diff.created.length && !diff.updated.length && !diff.removed.length) {
    console.log('  ✓ Discord matches the code exactly');
  }

  if (DISCORD_DEV_GUILD_ID) {
    console.log('\n── dev guild override (this is usually the culprit) ──────');
    console.log('  DISCORD_DEV_GUILD_ID is set to:', DISCORD_DEV_GUILD_ID);
    try {
      const guildCommands = (await rest.get(
        Routes.applicationGuildCommands(tokenAppId!, DISCORD_DEV_GUILD_ID)
      )) as Array<Record<string, unknown>>;
      console.log(`  commands registered in THAT guild only: ${guildCommands.length}`);
      console.log(
        '  ⚠ Commands in a dev guild exist ONLY in that guild. Every other server\n' +
        '    gets nothing from them. Leave DISCORD_DEV_GUILD_ID empty in production\n' +
        '    and restart the bot so the global list is what Discord serves.'
      );
    } catch (error) {
      console.log('  ✗ could not read that guild:', (error as Error).message);
      console.log('    The bot may not be in that guild, or the id is wrong.');
    }
  } else {
    console.log('\n  ✓ DISCORD_DEV_GUILD_ID is empty — global registration only, which is correct for production.');
  }

  console.log('\n── servers the bot is in ────────────────────────────────');
  try {
    const guilds = (await rest.get(Routes.userGuilds())) as Array<{ id: string; name: string }>;
    console.log(`  ${guilds.length} server(s):`);
    for (const guild of guilds) console.log(`   · ${guild.name} (${guild.id})`);
    if (guilds.length === 0) {
      console.log('  ⚠ The bot is in no servers. Invite it with the URL from /help → Invite MELO.');
    }
  } catch (error) {
    console.log('  ✗ could not list servers:', (error as Error).message);
  }

  // A guild can hold the bot while lacking the applications.commands grant. In
  // that state the per-guild command list is empty even though the global list is
  // populated, and nothing in the bot's own logs can see it.
  try {
    const guilds = (await rest.get(Routes.userGuilds())) as Array<{ id: string; name: string }>;
    for (const guild of guilds) {
      const guildCommands = (await rest
        .get(Routes.applicationGuildCommands(tokenAppId!, guild.id))
        .catch(() => null)) as Array<Record<string, unknown>> | null;
      if (guildCommands === null) continue;
      console.log(`\n── ${guild.name} ────────────────────────────────`);
      console.log(`  commands available in this server: ${guildCommands.length}`);
      if (global.length > 0 && guildCommands.length === 0) {
        console.log('  ✗ The global list has commands but this server sees none.');
        console.log('    This is the classic missing-OAuth2-scope symptom: the bot was');
        console.log('    invited with scope=bot but WITHOUT applications.commands.');
        console.log('    Fix: re-invite with BOTH scopes ticked — the URL must contain');
        console.log('         scope=bot%20applications.commands');
        console.log('    You do not need to remove or reinstall the bot.');
      } else if (guildCommands.length > 0 && global.length === 0) {
        console.log('  ! This server has commands but the global list is empty — dev-guild only.');
      }
    }
  } catch {
    // Guild listing already reported above; this block is best-effort.
  }

  console.log('\n── how to read this ─────────────────────────────────────');
  console.log('  registered globally: 0        → never registered. Restart the bot and check the console line');
  console.log('                                  "slash commands synchronised".');
  console.log('  missing from Discord > 0      → the code has commands Discord does not. Restart, or run');
  console.log('                                  npm run register:commands.');
  console.log('  all ✓ but /play still absent  → Discord cache. Global commands can take up to an hour on a');
  console.log('                                  FIRST registration. Re-inviting the bot does not speed it up.');
  console.log('  works in one server only      → DISCORD_DEV_GUILD_ID is set. See above.');
}

main().catch((error) => {
  console.error('Diagnostic failed:', error);
  process.exit(1);
});
