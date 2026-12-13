import { describe, expect, it } from 'vitest';
import { parse } from 'pg-connection-string';
import { describeConnectionStringProblem } from '../../apps/bot/src/config/env.js';

/**
 * The bot previously reported `{"err":"Invalid URL"}` when DATABASE_URL was
 * malformed, with nothing naming the variable or the cause. These tests pin down
 * both the real pg behaviour and the replacement message.
 */

describe("reproduction: what pg actually does", () => {
  it('throws a bare "Invalid URL" for a non-numeric port, which is the reported error', () => {
    expect(() => parse('postgres://u:p@host:abc/db')).toThrow(/Invalid URL/);
  });

  it('also throws for a doubled port, the most likely mistake', () => {
    expect(() => parse('postgres://u:p@host:5432:99/db')).toThrow(/Invalid URL/);
  });

  it('does NOT throw for "@" inside a password — pg takes the last @ as the separator', () => {
    const result = parse('postgres://u:p@ss@host:5432/db');
    expect(result.host).toBe('host');
    expect(result.password).toBe('p@ss');
  });

  it('accepts a well-formed URL', () => {
    const result = parse('postgresql://u:p@host:5432/db');
    expect(result.host).toBe('host');
    expect(result.port).toBe('5432');
  });
});

describe('describeConnectionStringProblem', () => {
  it('accepts a normal connection string', () => {
    expect(describeConnectionStringProblem('postgresql://user:secret@db.example.com:5432/melo')).toBeNull();
  });

  it('accepts a hosted provider string with options', () => {
    expect(
      describeConnectionStringProblem('postgres://u:p@ep-cool-1.us-east-2.aws.neon.tech/melo?sslmode=require')
    ).toBeNull();
  });

  it('accepts a percent-encoded password containing @', () => {
    expect(describeConnectionStringProblem('postgresql://u:p%40ss@host:5432/db')).toBeNull();
  });

  it('explains a doubled port instead of saying "Invalid URL"', () => {
    const message = describeConnectionStringProblem('postgres://u:p@host:5432:99/db');
    expect(message).toMatch(/more than one ":"/i);
  });

  it('does not blame the password for an "@" that pg handles correctly', () => {
    expect(describeConnectionStringProblem('postgres://u:p@ss@host:5432/db')).toBeNull();
  });

  it('rejects a non-numeric port', () => {
    expect(describeConnectionStringProblem('postgres://u:p@host:abc/db')).toMatch(/invalid port "abc"/i);
  });

  it('rejects an out-of-range port', () => {
    expect(describeConnectionStringProblem('postgres://u:p@host:99999/db')).toMatch(/out of range/i);
  });

  it('rejects a missing scheme', () => {
    expect(describeConnectionStringProblem('localhost:5432/melo')).toMatch(/must start with postgres:\/\//i);
  });

  it('rejects surrounding whitespace, which is invisible in a panel field', () => {
    expect(describeConnectionStringProblem(' postgres://u:p@host:5432/db')).toMatch(/whitespace/i);
    expect(describeConnectionStringProblem('postgres://u:p@host:5432/db ')).toMatch(/whitespace/i);
  });

  it('flags a missing host', () => {
    expect(describeConnectionStringProblem('postgres://u:p@/db')).toMatch(/no host/i);
  });

  it('rejects the literal placeholder left unsubstituted', () => {
    expect(describeConnectionStringProblem('DATABASE_URL')).toMatch(/must start with postgres:\/\//i);
  });

  it('accepts a URL with no explicit port, which Postgres defaults to 5432', () => {
    expect(describeConnectionStringProblem('postgres://u:p@host/db')).toBeNull();
  });
});
