import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { parseBoolean } from '@melo/shared';
import { validateLavalinkConfig } from './lavalink.js';

/**
 * Environment configuration, validated once at boot.
 * Fails fast with a readable report instead of crashing deep in a handler.
 */

/**
 * Explain what is wrong with a Postgres connection string in terms the user can
 * act on. Returns null when the string is usable.
 *
 * Why this exists: pg hands the string to `pg-connection-string`, which calls
 * `new URL()`. Anything it cannot parse throws a bare "Invalid URL" with no
 * mention of DATABASE_URL, so the failure reads as a mystery during migration.
 *
 * Measured against pg-connection-string 2.x, "Invalid URL" is thrown *only* for
 * a bad port. Verified shapes that throw:
 *   postgres://u:p@host:abc/db        non-numeric port
 *   postgres://u:p@host:54.32/db      float port
 *   postgres://u:p@host:-1/db         negative port
 *   postgres://u:p@host:5432:99/db    two colons (port pasted twice)
 * Passwords containing "@", ":" or spaces do NOT throw — pg takes the last "@"
 * as the userinfo separator — so this must not blame the password.
 */
export function describeConnectionStringProblem(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed !== value) return 'has leading or trailing whitespace — remove it';
  if (!/^postgres(ql)?:\/\//i.test(trimmed)) {
    return 'must start with postgres:// or postgresql://';
  }

  // pg uses the LAST "@" as the boundary between userinfo and host, so anything
  // before it (including further "@" and ":" characters) is the password.
  const afterScheme = trimmed.replace(/^postgres(ql)?:\/\//i, '');
  const at = afterScheme.lastIndexOf('@');
  const hostAndPath = at === -1 ? afterScheme : afterScheme.slice(at + 1);
  const authority = hostAndPath.split(/[/?]/)[0] ?? '';

  const colonCount = (authority.match(/:/g) ?? []).length;
  if (colonCount > 1) {
    return `has more than one ":" in the host section ("${authority}"). ` +
      'The port is probably included twice — it belongs once, e.g. postgres://user:pass@host:5432/db';
  }

  const port = colonCount === 1 ? authority.slice(authority.lastIndexOf(':') + 1) : '';
  if (port !== '') {
    if (!/^\d+$/.test(port)) {
      return `has an invalid port "${port}". The port must be a whole number, e.g. postgres://user:pass@host:5432/db`;
    }
    const numeric = Number(port);
    if (numeric < 1 || numeric > 65535) {
      return `has port ${port}, which is out of range — use 1-65535 (Postgres normally listens on 5432)`;
    }
  }

  if (authority === '') {
    return 'has no host — expected postgres://user:pass@host:5432/db';
  }
  return null;
}

/**
 * Boolean env parsing.
 *
 * Accepts the spellings a human actually types (`TRUE`, ` True `, `on`, `y`,
 * `1`). Previously only the exact strings `true`/`1`/`yes` counted, so
 * `DATABASE_SSL=TRUE` silently became false and a typo like `tru` was
 * indistinguishable from an intentional "off".
 */
const boolish = z
  .string()
  .optional()
  .transform((v) => parseBoolean(v) ?? false);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PUBLIC_URL: z.string().url().default('http://localhost:3000'),

  DISCORD_TOKEN: z.string().min(10, 'DISCORD_TOKEN is required'),
  DISCORD_CLIENT_ID: z.string().min(5, 'DISCORD_CLIENT_ID is required'),
  DISCORD_CLIENT_SECRET: z.string().optional().default(''),
  DISCORD_DEV_GUILD_ID: z.string().optional().default(''),
  DISCORD_OWNER_IDS: z.string().optional().default(''),

  DATABASE_URL: z
    .string()
    .min(5, 'DATABASE_URL is required')
    // pg passes the connection string to `pg-connection-string`, which calls
    // `new URL()`. An invalid port makes it throw a bare "Invalid URL" long
    // after this point, with nothing naming the variable at fault. Validate the
    // shape here so the message is actionable instead.
    .superRefine((value, ctx) => {
      const problem = describeConnectionStringProblem(value);
      if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `DATABASE_URL ${problem}` });
    }),
  DATABASE_SSL: boolish,

  LAVALINK_HOST: z.string().default('localhost'),
  LAVALINK_PORT: z.coerce.number().int().positive().default(2333),
  LAVALINK_PASSWORD: z.string().default('youshallnotpass'),
  // Kept as the raw string: `boolish` maps any unrecognised value to false,
  // which hides typos like "tru". `validateLavalinkConfig` parses it and can
  // then report the value instead of silently disagreeing with the panel.
  LAVALINK_SECURE: z.string().optional(),
  LAVALINK_NODE_ID: z.string().default('melo-main'),
  LAVALINK_EXTRA_NODES: z.string().optional().default(''),

  SESSION_SECRET: z.string().min(24).default('dev-only-change-me-please-32-characters-minimum'),
  ENCRYPTION_KEY: z.string().min(16).default('dev-only-change-me-32-bytes-minimum'),

  BOT_BRIDGE_SECRET: z.string().min(8).default('dev-bridge-secret-change-me'),
  BOT_INTERNAL_URL: z.string().default('http://127.0.0.1:8787'),
  // 0 means "use the port Pterodactyl allocated (SERVER_PORT)".
  // Resolved in the transform below so a bare 0 never reaches the listener.
  BOT_HTTP_PORT: z.coerce.number().int().min(0).max(65535).default(8787),
  MELO_SINGLE_PROCESS: boolish,

  DEFAULT_SEARCH_SOURCE: z.string().default('ytmsearch'),
  SPOTIFY_CLIENT_ID: z.string().optional().default(''),
  SPOTIFY_CLIENT_SECRET: z.string().optional().default(''),

  LYRICS_PROVIDER_URL: z.string().default('https://lrclib.net'),
  LYRICS_SEARCH_TIMEOUT_MS: z.coerce.number().int().positive().default(6000),

  MAX_QUEUE_SIZE: z.coerce.number().int().positive().default(500),
  MAX_PLAYLIST_TRACKS: z.coerce.number().int().positive().default(1000),
  MAX_PLAYLISTS_PER_USER: z.coerce.number().int().positive().default(100),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(25),
  DEFAULT_VOLUME: z.coerce.number().int().min(0).max(200).default(80),
  MAX_VOLUME: z.coerce.number().int().min(1).max(1000).default(200),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  METRICS_ENABLED: boolish
});

export type Env = z.infer<typeof envSchema>;

/** Minimal .env loader (no dependency, does not override real env vars). */
export function loadDotEnv(root = process.cwd()): void {
  const candidates = [resolve(root, '.env'), resolve(root, '../../.env')];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    const content = readFileSync(path, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = value;
    }
    return;
  }
}

export interface Config {
  env: Env;
  isProduction: boolean;
  ownerIds: string[];
  lavalinkNodes: Array<{ id: string; host: string; port: number; authorization: string; secure: boolean }>;
  /** Lavalink configuration faults — reported at boot, never fatal. */
  lavalinkProblems: string[];
  maxUploadBytes: number;
}


export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  • ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid MELO environment configuration:\n${issues}\n\nCopy .env.example to .env and fill in the required values.`);
  }
  const env = parsed.data;

  // A port of 0 means "bind whatever port the host allocated". Pterodactyl
  // exposes exactly one routable port per server as SERVER_PORT; without this
  // the bridge would listen on 8787, which nothing outside the container can
  // reach. Falls back to 8787 for local development.
  if (env.BOT_HTTP_PORT === 0) {
    const allocated = Number(source.SERVER_PORT);
    env.BOT_HTTP_PORT = Number.isInteger(allocated) && allocated > 0 && allocated < 65536
      ? allocated
      : 8787;
  }

  return {
    env,
    isProduction: env.NODE_ENV === 'production',
    ownerIds: env.DISCORD_OWNER_IDS.split(',').map((s) => s.trim()).filter(Boolean),
    maxUploadBytes: Math.round(env.MAX_UPLOAD_MB * 1024 * 1024),
    ...(() => {
      const lavalink = validateLavalinkConfig({
        host: env.LAVALINK_HOST,
        port: env.LAVALINK_PORT,
        password: env.LAVALINK_PASSWORD,
        secureRaw: env.LAVALINK_SECURE,
        nodeId: env.LAVALINK_NODE_ID,
        extraNodesRaw: env.LAVALINK_EXTRA_NODES
      });
      return { lavalinkNodes: lavalink.nodes, lavalinkProblems: lavalink.problems };
    })()
  };
}
