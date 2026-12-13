import { json, handler, requireUser, ApiValidationError } from '@/lib/http';
import { bridge } from '@/lib/bridge';

/** Live track search through the bot's audio nodes. */
export const GET = handler(async (request) => {
  const user = await requireUser();
  const url = new URL(request.url);
  const query = url.searchParams.get('q')?.trim();
  const guildId = url.searchParams.get('guildId');
  if (!query || query.length < 2) throw new ApiValidationError('Search needs at least 2 characters');
  if (!guildId) throw new ApiValidationError('guildId is required');
  const result = await bridge.search(guildId, user.id, query);
  if (!result) return json({ tracks: [], playlistName: null, offline: true });
  return json(result);
});
