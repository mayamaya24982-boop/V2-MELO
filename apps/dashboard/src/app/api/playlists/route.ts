import { z } from 'zod';
import { json, handler, requireUser, parseBody } from '@/lib/http';
import { getDb } from '@/lib/db';

/**
 * Personal playlist library.
 * Privacy: `listForUser` only returns the caller's playlists (plus public ones
 * when explicitly requested), and the API never accepts an owner override.
 */

export const GET = handler(async (request) => {
  const user = await requireUser();
  const url = new URL(request.url);
  const publicOnly = url.searchParams.get('scope') === 'public';
  const query = url.searchParams.get('q') ?? undefined;
  const db = getDb();
  const playlists = await db.playlists.listForUser(user.id, { includePublic: publicOnly, query });
  return json({ playlists });
});

const createSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(300).nullish(),
  isPublic: z.boolean().optional(),
  isCollaborative: z.boolean().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish()
});

export const POST = handler(async (request) => {
  const user = await requireUser();
  const body = await parseBody(request, createSchema);
  const db = getDb();
  const playlist = await db.playlists.create({
    ownerId: user.id,
    name: body.name,
    description: body.description ?? null,
    isPublic: body.isPublic ?? false,
    isCollaborative: body.isCollaborative ?? false,
    color: body.color ?? null
  });
  return json({ playlist }, 201);
});
