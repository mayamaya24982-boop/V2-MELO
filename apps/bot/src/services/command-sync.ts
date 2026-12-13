import { Routes } from 'discord.js';
import type { Logger } from '../utils/logger.js';

/**
 * Global slash-command synchronisation.
 *
 * Why this exists: the bot previously required a manual
 * `npm run register:commands` after every deploy. That is easy to forget, so a
 * deploy could ship new commands that silently never appeared, and deleted
 * commands stayed live forever. This module makes Discord's registered state a
 * function of the code, reconciled on every boot.
 *
 * Design rules, each of which maps to a real Discord behaviour:
 *
 *  - **Global commands only.** Guild-scoped registration is only used for the
 *    optional dev guild. Global commands are inherited by every guild the bot is
 *    authorised in, so no per-guild registration is ever needed.
 *  - **One bulk PUT for adds and updates.** A bulk overwrite is idempotent and
 *    reconciles by name, so running it twice does not create duplicates. It is
 *    also a single request instead of N.
 *  - **DELETE only what disappeared.** Bulk PUT does not remove commands that no
 *    longer exist in code, so stale ones must be removed explicitly.
 *  - **No request when nothing changed.** The current registration is read once
 *    and hashed; if the hash matches, no write is issued at all.
 *  - **Restart-safe.** State is compared against Discord itself, not a local
 *    cache file, so a wiped filesystem or a moved container still converges.
 */

/** Minimal slice of the discord.js REST client that this module depends on. */
export interface CommandRest {
  get(route: string): Promise<unknown>;
  put(route: string, options: { body: unknown }): Promise<unknown>;
  delete(route: string): Promise<unknown>;
}

/**
 * Mirrors the app's `Command` shape: the definition lives on `.data` (a
 * discord.js builder), so this manager accepts exactly what `commands/index.ts`
 * exports and does not require the registry to be reshaped for it.
 */
export interface CommandDefinition {
  data: { toJSON(): unknown };
}

export interface SyncOptions {
  clientId: string;
  commands: readonly CommandDefinition[];
  /** When set, commands are ALSO registered in this guild for instant testing. */
  devGuildId?: string | undefined;
  log: Logger;
  rest: CommandRest;
  /** Retry policy for 429/5xx responses. */
  maxRetries?: number;
  /** Base delay in ms for exponential backoff. */
  baseDelayMs?: number;
  /** Injectable sleep so tests do not actually wait. */
  sleep?: (ms: number) => Promise<void>;
}

export interface SyncResult {
  /** true when Discord already matched the code, so no write was sent. */
  unchanged: boolean;
  registered: number;
  created: string[];
  updated: string[];
  removed: string[];
  /** Commands registered in the dev guild, if one is configured. */
  devGuildRegistered: number;
}

/**
 * Stable serialise: object keys are sorted at every depth so the hash of a
 * definition does not change when the author reorders `setName` vs
 * `setDescription`. Arrays keep their order, because option order is meaningful
 * in Discord's UI.
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    // undefined must be dropped, not stringified, or two equal definitions differ.
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

/** Deterministic fingerprint of a command definition. */
export function hashCommand(definition: unknown): string {
  // FNV-1a, 32-bit, hex. Chosen because it is dependency-free and stable across
  // Node versions (crypto hashing would work too but async APIs complicate sync).
  const text = stableStringify(definition);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export interface CommandDiff {
  created: string[];
  updated: string[];
  removed: string[];
  unchanged: string[];
}

/**
 * Compare the definitions in code against what Discord currently holds.
 * `remote` is Discord's array of command payloads.
 */
export function diffCommandSets(
  local: readonly CommandDefinition[],
  remote: readonly { name?: string; [key: string]: unknown }[]
): CommandDiff {
  const remoteByName = new Map<string, Record<string, unknown>>();
  for (const command of remote) {
    if (typeof command?.name === 'string') remoteByName.set(command.name, command);
  }

  const created: string[] = [];
  const updated: string[] = [];
  const unchanged: string[] = [];

  for (const command of local) {
    const payload = command.data.toJSON() as Record<string, unknown>;
    const name = String(payload.name);
    const existing = remoteByName.get(name);
    if (!existing) {
      created.push(name);
      continue;
    }
    remoteByName.delete(name);
    // Discord adds server-side fields (id, application_id, version). Compare only
    // the keys we actually send, so a version bump is not mistaken for a change.
    const comparable = Object.fromEntries(
      Object.keys(payload).map((key) => [key, existing[key]])
    );
    if (hashCommand(comparable) === hashCommand(payload)) unchanged.push(name);
    else updated.push(name);
  }

  return { created, updated, removed: [...remoteByName.keys()], unchanged };
}

/**
 * Discord validates a bulk command overwrite as a single unit: one malformed
 * entry rejects the whole array with 400, and the application is left with
 * whatever it had. That failure mode removes every command at once, so the
 * payload is validated locally first and the request is refused instead.
 */
export function validateCommandPayloads(payloads: readonly Record<string, unknown>[]): void {
  const seen = new Set<string>();
  for (const payload of payloads) {
    const name = payload.name;
    if (typeof name !== 'string' || !/^[\w-]{1,32}$/.test(name)) {
      throw new Error(`Invalid command name ${JSON.stringify(name)} — must match /^[\w-]{1,32}$/`);
    }
    if (seen.has(name)) {
      // Discord keeps only the last duplicate, so the earlier command would
      // silently never appear. Fail loudly instead.
      throw new Error(`Duplicate command name "${name}" in the registry`);
    }
    seen.add(name);
    if (payload.type !== 1) {
      throw new Error(`Command "${name}" has type ${String(payload.type)}; chat-input commands must be type 1`);
    }
    const description = payload.description;
    if (typeof description !== 'string' || description.length === 0 || description.length > 100) {
      throw new Error(`Command "${name}" description must be 1-100 characters`);
    }
  }
}

function isRateLimited(error: unknown): boolean {
  const candidate = error as { status?: number; retryAfter?: number };
  return candidate?.status === 429 || typeof candidate?.retryAfter === 'number';
}

function statusOf(error: unknown): number | undefined {
  return (error as { status?: number })?.status;
}

/**
 * Run one REST call with retries for rate limits and transient server errors.
 * 4xx other than 429 are permanent (bad token, bad payload) and are rethrown
 * immediately — retrying them would waste API budget and delay the failure.
 */
export async function withRetries<T>(
  operation: () => Promise<T>,
  options: { maxRetries: number; baseDelayMs: number; sleep: (ms: number) => Promise<void>; log: Logger; label: string }
): Promise<T> {
  const { maxRetries, baseDelayMs, sleep, log, label } = options;
  let attempt = 0;
  for (;;) {
    try {
      return await operation();
    } catch (error) {
      const status = statusOf(error);
      const retriable = isRateLimited(error) || status === undefined || status >= 500;
      if (!retriable || attempt >= maxRetries) throw error;
      const retryAfter = (error as { retryAfter?: number }).retryAfter;
      // Discord's own retryAfter is authoritative; otherwise back off 2^attempt
      // with jitter so concurrent bots do not retry in lockstep.
      const wait = retryAfter ?? baseDelayMs * 2 ** attempt + Math.floor(Math.random() * 250);
      attempt += 1;
      log.warn({ label, attempt, waitMs: wait, status }, 'Discord REST retry');
      await sleep(wait);
    }
  }
}

const DEFAULT_SLEEP = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Reconcile Discord's global command list with the code.
 * Safe to call on every boot; it performs no writes when already in sync.
 */
export async function syncGlobalCommands(options: SyncOptions): Promise<SyncResult> {
  const {
    clientId,
    commands,
    devGuildId,
    log,
    rest,
    maxRetries = 3,
    baseDelayMs = 500,
    sleep = DEFAULT_SLEEP
  } = options;

  const payload = commands.map((command) => command.data.toJSON() as Record<string, unknown>);
  validateCommandPayloads(payload);
  const globalRoute = Routes.applicationCommands(clientId);

  const current = (await withRetries(() => rest.get(globalRoute), {
    maxRetries, baseDelayMs, sleep, log, label: 'get-global-commands'
  })) as { name?: string; [key: string]: unknown }[];

  if (!Array.isArray(current)) {
    throw new Error('Unexpected response while reading global commands from Discord');
  }

  const diff = diffCommandSets(commands, current);
  const changed = diff.created.length + diff.updated.length + diff.removed.length > 0;

  if (changed) {
    // Bulk overwrite handles create + update in a single request, and is
    // idempotent: running it twice will not produce duplicates.
    await withRetries(() => rest.put(globalRoute, { body: payload }), {
      maxRetries, baseDelayMs, sleep, log, label: 'put-global-commands'
    });
    for (const name of diff.removed) {
      const existing = current.find((command) => command.name === name) as { id?: string } | undefined;
      if (!existing?.id) continue;
      await withRetries(() => rest.delete(Routes.applicationCommand(clientId, existing.id!)), {
        maxRetries, baseDelayMs, sleep, log, label: `delete-command:${name}`
      });
    }
  }

  let devGuildRegistered = 0;
  if (devGuildId) {
    // Dev-guild registration is additive and instant. It is only for testing and
    // never used to serve production guilds, so global commands remain the
    // single source of truth.
    const route = Routes.applicationGuildCommands(clientId, devGuildId);
    const result = (await withRetries(() => rest.put(route, { body: payload }), {
      maxRetries, baseDelayMs, sleep, log, label: 'put-dev-guild'
    })) as unknown[];
    devGuildRegistered = Array.isArray(result) ? result.length : payload.length;
  }

  return {
    unchanged: !changed,
    registered: payload.length,
    created: diff.created,
    updated: diff.updated,
    removed: diff.removed,
    devGuildRegistered
  };
}
