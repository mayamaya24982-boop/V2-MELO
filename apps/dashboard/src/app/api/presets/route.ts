import { z } from 'zod';
import { sanitizeBands, EQ_FREQUENCIES, FILTER_PRESETS } from '@melo/shared';
import { json, handler, requireUser, parseBody } from '@/lib/http';
import { getDb } from '@/lib/db';

/** Personal equalizer presets (built-in catalogue + user saved). */

const presetSchema = z.object({
  name: z.string().min(2).max(50),
  bands: z.array(z.number().min(-12).max(12)).length(EQ_FREQUENCIES.length),
  effects: z.record(z.string(), z.unknown()).default({}),
  preamp: z.number().min(0.1).max(2).default(1),
  isPublic: z.boolean().default(false)
});

export const GET = handler(async () => {
  const user = await requireUser();
  const db = getDb();
  const saved = await db.presets.listForUser(user.id);
  return json({
    builtIn: FILTER_PRESETS.map((p) => ({ id: p.id, name: p.name, description: p.description, bands: p.bands, category: p.category, signature: p.signature ?? false })),
    saved
  });
});

export const POST = handler(async (request) => {
  const user = await requireUser();
  const body = await parseBody(request, presetSchema);
  const bands = sanitizeBands(body.bands);
  const preset = await getDb().presets.create({
    ownerId: user.id,
    name: body.name,
    bands,
    effects: body.effects,
    preamp: body.preamp,
    isPublic: body.isPublic
  });
  return json({ preset }, 201);
});

const deleteSchema = z.object({ id: z.string().uuid() });

export const DELETE = handler(async (request) => {
  const user = await requireUser();
  const body = await parseBody(request, deleteSchema);
  const deleted = await getDb().presets.delete(body.id, user.id);
  return json({ ok: deleted });
});
