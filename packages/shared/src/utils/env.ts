/**
 * Environment-value parsing shared by the bot and the dashboard.
 *
 * These exist because a mistyped boolean used to fail *closed and silently*:
 * `LAVALINK_SECURE=tru` became `false` with no warning, so the intent recorded
 * in a panel variable and the value the process actually used could disagree
 * with nothing anywhere saying so. Anything that looks like an attempt at a
 * boolean is now either accepted, or reported — never quietly reinterpreted.
 */

/** Values a human plausibly means as "on". */
const TRUTHY = new Set(['true', 't', 'yes', 'y', '1', 'on', 'enable', 'enabled']);
/** Values a human plausibly means as "off". */
const FALSY = new Set(['false', 'f', 'no', 'n', '0', 'off', 'disable', 'disabled', '']);

function normalise(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase();
}

/**
 * Strict boolean parse.
 *
 * Returns the parsed boolean, or `undefined` when the value is not a
 * recognisable boolean. Callers should surface `undefined` rather than
 * substituting a default, otherwise a typo becomes an invisible config change.
 */
export function parseBoolean(value: unknown): boolean | undefined {
  const text = normalise(value);
  if (TRUTHY.has(text)) return true;
  if (FALSY.has(text)) return false;
  return undefined;
}

/**
 * Lenient boolean parse for call sites that must produce a value.
 *
 * Accepts anything `parseBoolean` accepts. Anything else is treated as false —
 * matching the previous behaviour — but the caller is expected to have already
 * reported the unrecognised value.
 */
export function parseBooleanOr(value: unknown, fallback = false): boolean {
  return parseBoolean(value) ?? fallback;
}
