import { describe, expect, it } from 'vitest';
import { parseBoolean, parseBooleanOr } from '@melo/shared';

/**
 * These tests exist because `LAVALINK_SECURE` (and DATABASE_SSL,
 * MELO_SINGLE_PROCESS, METRICS_ENABLED) used to be parsed as
 *
 *     v === 'true' || v === '1' || v === 'yes'
 *
 * so `TRUE`, ` True ` and `y` were all interpreted as *false* with nothing
 * logged. A value could therefore disagree with what the panel displayed.
 */
describe('parseBoolean', () => {
  it.each(['true', 'TRUE', 'True', ' True ', 't', 'yes', 'YES', 'y', '1', 'on', 'enabled'])(
    'accepts %j as true',
    (value) => {
      expect(parseBoolean(value)).toBe(true);
    }
  );

  it.each(['false', 'FALSE', 'False', ' false ', 'f', 'no', 'NO', 'n', '0', 'off', 'disabled', ''])(
    'accepts %j as false',
    (value) => {
      expect(parseBoolean(value)).toBe(false);
    }
  );

  it.each(['tru', 'ture', 'flase', 'yess', 'enabledx', 'none', '2', '-1', 'yes please', 'on!'])(
    'reports %j as unrecognised rather than guessing',
    (value) => {
      expect(parseBoolean(value)).toBeUndefined();
    }
  );

  it('treats unset as false, because unset means the feature is off', () => {
    // An unset panel variable is genuinely off — not a typo — so this must
    // produce a value rather than an "unrecognised" warning on every boot.
    expect(parseBoolean(undefined)).toBe(false);
    expect(parseBoolean(null)).toBe(false);
  });

  it('never returns true for a typo of false', () => {
    // The dangerous direction: a typo must not silently enable TLS or SSL.
    expect(parseBoolean('flase')).not.toBe(true);
  });

  it('parseBooleanOr falls back when unrecognised', () => {
    expect(parseBooleanOr('tru')).toBe(false);
    expect(parseBooleanOr('tru', true)).toBe(true);
    expect(parseBooleanOr('TRUE')).toBe(true);
  });
});
