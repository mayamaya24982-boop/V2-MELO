import { z } from 'zod';
import { json, handler, requireUser, parseBody, ApiForbiddenError } from '@/lib/http';
import { getDb } from '@/lib/db';
import { bridge } from '@/lib/bridge';

/**
 * Server configuration (DJ roles, volumes, fairness…).
 * Reads are limited to servers the user shares with MELO (validated through
 * the bridge). Writes additionally require Manage Server, which the bot checks
 * again through its own permission guard.
 */

async function assertGuildAccess(userId: string, guildId: string): Promise<void> {
  const guilds = await bridge.guilds(userId);
  if (!guilds) throw new ApiForbiddenError('Cannot verify your server access right now');
  if (!guilds.some((g) => g.id === guildId)) throw new ApiForbiddenError('You are not a member of that server');
}

export const GET = handler(async (request) => {
  const user = await requireUser();
  const guildId = new URL(request.url).searchParams.get('guildId');
  if (!guildId) return json({ error: 'guildId required', code: 'BAD_REQUEST' }, 400);
  await assertGuildAccess(user.id, guildId);
  const config = await getDb().guilds.getConfig(guildId);
  const actions = await getDb().guilds.recentActions(guildId, 10).catch(() => []);
  return json({ config, actions });
});

const patchSchema = z.object({
  guildId: z.string().min(5),
  djRoleIds: z.array(z.string()).max(10).optional(),
  defaultVolume: z.number().int().min(0).max(200).optional(),
  maxQueueSize: z.number().int().min(1).max(5000).optional(),
  voteSkipEnabled: z.boolean().optional(),
  voteSkipRatio: z.number().min(0.1).max(1).optional(),
  autoplayDefault: z.boolean().optional(),
  fairQueueEnabled: z.boolean().optional(),
  fairQueueMaxAhead: z.number().int().min(1).max(20).optional(),
  announceNowPlaying: z.boolean().optional(),
  twentyFourSeven: z.boolean().optional(),
  restrictToDj: z.boolean().optional()
});

export const PATCH = handler(async (request) => {
  const user = await requireUser();
  const body = await parseBody(request, patchSchema);
  await assertGuildAccess(user.id, body.guildId);
  const { guildId, ...patch } = body;
  const config = await getDb().guilds.updateConfig(guildId, patch);
  await getDb().guilds.logAction({ guildId, actorId: user.id, action: 'dashboard.settings', detail: JSON.stringify(patch) }).catch(() => undefined);
  return json({ config });
});
