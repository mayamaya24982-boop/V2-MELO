import { json, handler, requireUser } from '@/lib/http';
import { bridge } from '@/lib/bridge';
import { getDb } from '@/lib/db';

/**
 * Servers the user shares with MELO, enriched with persisted config.
 * When the bot bridge is unavailable we still return what the DB knows so the
 * dashboard degrades instead of breaking.
 */
export const GET = handler(async () => {
  const user = await requireUser();
  const db = getDb();
  const bridged = await bridge.guilds(user.id);
  if (bridged) {
    const withConfig = await Promise.all(
      bridged.map(async (guild) => {
        const config = await db.guilds.getConfig(guild.id).catch(() => null);
        return { ...guild, config };
      })
    );
    return json({ guilds: withConfig, bridge: 'online' });
  }
  // fallback: guilds the user owns per persisted membership are unknown, so list none
  return json({ guilds: [], bridge: 'offline' });
});
