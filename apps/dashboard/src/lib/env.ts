import { z } from 'zod';

/**
 * Dashboard environment. Validated lazily so `next build` works without
 * secrets, while runtime failures are explicit.
 */
const schema = z.object({
  DATABASE_URL: z.string().min(5),
  DATABASE_SSL: z.string().optional(),
  DISCORD_CLIENT_ID: z.string().min(5),
  DISCORD_CLIENT_SECRET: z.string().default(''),
  SESSION_SECRET: z.string().min(24),
  BOT_BRIDGE_SECRET: z.string().min(8),
  BOT_INTERNAL_URL: z.string().default('http://127.0.0.1:8787'),
  PUBLIC_URL: z.string().default('http://localhost:3000'),
  NEXT_PUBLIC_WS_URL: z.string().optional(),
  MAX_PLAYLIST_TRACKS: z.coerce.number().default(1000),
  MAX_PLAYLISTS_PER_USER: z.coerce.number().default(100),
  NODE_ENV: z.string().default('development')
});

export type DashboardEnv = z.infer<typeof schema>;

let cached: DashboardEnv | null = null;

export function getEnv(): DashboardEnv {
  if (cached) return cached;
  const parsed = schema.safeParse({
    DATABASE_URL: process.env.DATABASE_URL ?? '',
    DATABASE_SSL: process.env.DATABASE_SSL,
    DISCORD_CLIENT_ID: process.env.DISCORD_CLIENT_ID ?? '',
    DISCORD_CLIENT_SECRET: process.env.DISCORD_CLIENT_SECRET ?? '',
    SESSION_SECRET: process.env.SESSION_SECRET ?? '',
    BOT_BRIDGE_SECRET: process.env.BOT_BRIDGE_SECRET ?? '',
    BOT_INTERNAL_URL: process.env.BOT_INTERNAL_URL ?? 'http://127.0.0.1:8787',
    PUBLIC_URL: process.env.PUBLIC_URL ?? 'http://localhost:3000',
    NEXT_PUBLIC_WS_URL: process.env.NEXT_PUBLIC_WS_URL,
    MAX_PLAYLIST_TRACKS: process.env.MAX_PLAYLIST_TRACKS ?? 1000,
    MAX_PLAYLISTS_PER_USER: process.env.MAX_PLAYLISTS_PER_USER ?? 100,
    NODE_ENV: process.env.NODE_ENV ?? 'development'
  });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(', ');
    throw new Error(`Dashboard environment is invalid: ${issues}. See .env.example.`);
  }
  cached = parsed.data;
  return cached;
}

export function isDiscordConfigured(): boolean {
  try {
    const env = getEnv();
    return Boolean(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET);
  } catch {
    return false;
  }
}

export function publicUrl(): string {
  return process.env.PUBLIC_URL ?? 'http://localhost:3000';
}
