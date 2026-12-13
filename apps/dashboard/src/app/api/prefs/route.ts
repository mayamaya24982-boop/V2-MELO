import { z } from 'zod';
import { json, handler, requireUser, parseBody } from '@/lib/http';
import { getDb } from '@/lib/db';

/** Personal playback preferences used by the bot when a session starts. */

export const GET = handler(async () => {
  const user = await requireUser();
  const prefs = await getDb().users.getPrefs(user.id);
  return json({ prefs });
});

const patchSchema = z.object({
  defaultVolume: z.number().int().min(0).max(200).optional(),
  filterPresetId: z.string().max(60).nullable().optional(),
  autoplay: z.boolean().optional(),
  theme: z.enum(['dark', 'light', 'system']).optional()
});

export const PATCH = handler(async (request) => {
  const user = await requireUser();
  const body = await parseBody(request, patchSchema);
  const prefs = await getDb().users.updatePrefs(user.id, body);
  return json({ prefs });
});
