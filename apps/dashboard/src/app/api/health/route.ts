import { json } from '@/lib/http';
import { bridge } from '@/lib/bridge';
import { getDb } from '@/lib/db';

/** Public health probe for Render + the developer page. */
export async function GET() {
  const db = await getDb()
    .healthcheck()
    .catch(() => ({ connected: false, latencyMs: null }));
  const report = await bridge.health();
  return json(
    {
      ok: db.connected,
      database: db,
      bot: report
        ? {
            version: report.version,
            uptimeSeconds: report.uptimeSeconds,
            connected: report.bot.connected,
            pingMs: report.bot.pingMs,
            guilds: report.bot.guilds,
            users: report.bot.users,
            nodes: report.lavalink.nodes,
            memoryMb: report.memoryMb
          }
        : null,
      bridge: report ? 'online' : 'offline',
      time: new Date().toISOString()
    },
    db.connected ? 200 : 503
  );
}
