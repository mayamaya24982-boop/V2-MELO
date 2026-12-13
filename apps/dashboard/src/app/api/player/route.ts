import { z } from 'zod';
import { json, handler, requireUser, parseBody, ApiValidationError } from '@/lib/http';
import { bridge } from '@/lib/bridge';

/**
 * Live player state for a server.
 * GET  /api/player?guildId=…        → snapshot
 * POST /api/player { guildId, action, params } → control
 */

const controlSchema = z.object({
  guildId: z.string().min(5),
  action: z.enum([
    'play-query',
    'play-tracks',
    'pause',
    'resume',
    'skip',
    'previous',
    'stop',
    'seek',
    'volume',
    'repeat',
    'shuffle',
    'clear-queue',
    'remove-track',
    'move-track',
    'jump-track',
    'autoplay',
    'dj-mode',
    'join',
    'leave',
    'apply-filters',
    'save-queue'
  ]),
  params: z.record(z.string(), z.unknown()).optional()
});

export const GET = handler(async (request) => {
  const user = await requireUser();
  const guildId = new URL(request.url).searchParams.get('guildId');
  if (!guildId) throw new ApiValidationError('guildId is required');
  const result = await bridge.session(guildId, user.id);
  if (!result) return json({ snapshot: null, bridge: 'offline' });
  return json({ snapshot: result.snapshot, bridge: 'online' });
});

export const POST = handler(async (request) => {
  const user = await requireUser();
  const body = await parseBody(request, controlSchema);
  const result = await bridge.control(body.guildId, user.id, body.action, body.params ?? {});
  if (!result) return json({ ok: false, message: 'The music service is unreachable right now.' }, 503);
  return json(result, result.ok ? 200 : 400);
});
