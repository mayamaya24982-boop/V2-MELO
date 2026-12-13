import { z } from 'zod';
import { json, handler, requireUser, parseBody, ApiValidationError } from '@/lib/http';
import { bridge } from '@/lib/bridge';

/**
 * Voice channel status control.
 * Discord lets a bot set the *channel* status text only — never a listener's
 * personal activity — and requires MANAGE_CHANNEL. The bridge applies it with
 * the bot's own permissions and reports the real outcome.
 */

const schema = z.object({
  guildId: z.string().min(5),
  action: z.enum(['apply', 'refresh', 'clear']),
  channelId: z.string().min(5).optional()
});

export const POST = handler(async (request) => {
  const user = await requireUser();
  const body = await parseBody(request, schema);
  const result = await bridge.voiceStatus(body.guildId, user.id, body.action, body.channelId);
  if (!result) throw new ApiValidationError('The bot bridge is offline — status updates need the bot worker running.');
  return json(result);
});
