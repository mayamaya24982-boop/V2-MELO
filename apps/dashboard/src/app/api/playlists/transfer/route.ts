import { z } from 'zod';
import { json, handler, requireUser, parseBody, ApiValidationError } from '@/lib/http';
import { getDb } from '@/lib/db';

/**
 * Playlist transfer: export (download) and import (upload / paste).
 * Format `melo.playlist.v1` — stable, documented in docs/playlists.md, and
 * compatible with MELO's own exports only (no third-party scraping).
 */

const exportTrack = z.object({
  title: z.string(),
  author: z.string(),
  identifier: z.string(),
  uri: z.string().nullable(),
  durationMs: z.number(),
  sourceName: z.string().nullable()
});

const exportSchema = z.object({
  format: z.literal('melo.playlist.v1'),
  name: z.string().min(1).max(100),
  description: z.string().max(500).nullable().optional(),
  isPublic: z.boolean().optional(),
  tracks: z.array(exportTrack).min(1).max(1000)
});

/** GET /api/playlists/transfer?id=… → downloadable Melo playlist document. */
export const GET = handler(async (request) => {
  const user = await requireUser();
  const id = new URL(request.url).searchParams.get('id');
  if (!id) throw new ApiValidationError('id is required');
  const detail = await getDb().playlists.detail(id, user.id);
  const document = {
    format: 'melo.playlist.v1' as const,
    exportedAt: new Date().toISOString(),
    name: detail.name,
    description: detail.description,
    isPublic: detail.isPublic,
    tracks: detail.tracks.map((t) => ({
      title: t.title,
      author: t.author,
      identifier: t.identifier,
      uri: t.uri,
      durationMs: t.durationMs,
      sourceName: t.sourceName
    }))
  };
  const response = json(document);
  response.headers.set(
    'content-disposition',
    `attachment; filename="${detail.name.replace(/[^a-z0-9-_ ]/gi, '').slice(0, 60) || 'melo-playlist'}.melo.json"`
  );
  return response;
});

/** POST /api/playlists/transfer → create a playlist from an uploaded document. */
export const POST = handler(async (request) => {
  const user = await requireUser();
  const body = await parseBody(request, exportSchema);
  const db = getDb();
  const playlist = await db.playlists.importPlaylist(user.id, {
    name: body.name,
    description: body.description ?? null,
    isPublic: body.isPublic ?? false,
    tracks: body.tracks
  });
  return json({ playlist }, 201);
});
