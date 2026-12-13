import { z } from 'zod';
import { MOOD_KEYS } from '@melo/shared';
import { json, handler, requireUser, parseBody } from '@/lib/http';
import { bridge } from '@/lib/bridge';

/**
 * Discovery is computed by the bot (it owns the audio nodes). The dashboard
 * asks the bridge to queue a mood mix; the recommendation list shown in the UI
 * comes from /api/discovery GET which proxies the bridge search per mood seed.
 *
 * Rather than duplicating the recommendation engine, we expose the mood seed
 * catalogue here and let the browser render reasons returned by the bridge.
 */
const MIX_SEEDS: Record<string, string[]> = {
  chill: ['lofi chill mix', 'chill acoustic playlist'],
  gaming: ['gaming music mix', 'epic game soundtrack'],
  party: ['party hits mix', 'dance party playlist'],
  focus: ['focus instrumental', 'study music no lyrics'],
  'night-drive': ['night drive synthwave', 'late night drive'],
  workout: ['workout motivation mix', 'gym hip hop'],
  romantic: ['love songs playlist', 'romantic slow jams'],
  rainy: ['rainy day playlist', 'rainy piano']
};

export const GET = handler(async (request) => {
  await requireUser();
  const url = new URL(request.url);
  const mood = url.searchParams.get('mood');
  const guildId = url.searchParams.get('guildId');
  if (!mood || !MOOD_KEYS.includes(mood as never)) {
    return json({ seeds: MIX_SEEDS, moods: MOOD_KEYS });
  }
  if (!guildId) return json({ tracks: [], offline: true });
  const seeds = MIX_SEEDS[mood] ?? [];
  const results = await Promise.all(
    seeds.map(async (seed) => {
      const found = await bridge.search(guildId, (await requireUser()).id, seed);
      return found?.tracks ?? [];
    })
  );
  const seen = new Set<string>();
  const tracks = results.flat().filter((track) => {
    if (seen.has(track.identifier)) return false;
    seen.add(track.identifier);
    return true;
  });
  return json({ tracks: tracks.slice(0, 20), seeds });
});

const queueSchema = z.object({ guildId: z.string().min(5), mood: z.enum(MOOD_KEYS), voiceChannelId: z.string().min(5) });

export const POST = handler(async (request) => {
  const user = await requireUser();
  const body = await parseBody(request, queueSchema);
  const result = await bridge.control(body.guildId, user.id, 'play-query', { query: MIX_SEEDS[body.mood]?.[0] ?? body.mood, voiceChannelId: body.voiceChannelId });
  return json(result ?? { ok: false, message: 'Music service offline' });
});
