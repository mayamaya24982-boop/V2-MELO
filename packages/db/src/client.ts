import pg from 'pg';

/**
 * Minimal SQL client interface.
 *
 * MELO queries through this interface only, so the same repositories run on
 * `pg` (production) and PGlite (hermetic tests) with zero conditional code in
 * the repositories themselves.
 */
export interface SqlClient {
  query<T = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<{ rows: T[]; rowCount: number | null }>;
  withTransaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T>;
}

type PgPool = pg.Pool;

export interface PgClientOptions {
  connectionString: string;
  ssl?: boolean | { rejectUnauthorized: boolean };
  max?: number;
  applicationName?: string;
  statementTimeoutMs?: number;
}

export function createPgPool(options: PgClientOptions): PgPool {
  return new pg.Pool({
    connectionString: options.connectionString,
    ssl: options.ssl,
    max: options.max ?? 10,
    application_name: options.applicationName ?? 'melo',
    statement_timeout: options.statementTimeoutMs ?? 15_000,
    connectionTimeoutMillis: 10_000
  });
}

export class PgSqlClient implements SqlClient {
  constructor(private readonly target: PgPool | pg.PoolClient) {}

  async query<T = Record<string, unknown>>(text: string, params: readonly unknown[] = []): Promise<{ rows: T[]; rowCount: number | null }> {
    const result = await this.target.query(text, params as unknown[]);
    return { rows: result.rows as T[], rowCount: result.rowCount };
  }

  async withTransaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
    if ('release' in this.target && typeof (this.target as pg.PoolClient).release === 'function') {
      // already inside a transaction client
      return fn(this);
    }
    const client = await (this.target as PgPool).connect();
    try {
      await client.query('BEGIN');
      const tx = new PgSqlClient(client);
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}

/**
 * Adapter around any object exposing `.query(sql, params)` (e.g. PGlite).
 *
 * Multi-statement SQL (migrations) is executed through `.exec()` when the
 * driver provides it, because the PostgreSQL extended query protocol used by
 * `.query()` rejects multiple statements and dollar-quoted bodies.
 */
export function fromQueryable(queryable: {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[]; affectedRows?: number }> | { rows: T[] };
  exec?(sql: string): Promise<unknown>;
}): SqlClient {
  type Result<T> = { rows: T[]; affectedRows?: number } | { rows: T[] };
  const isMultiStatement = (sql: string): boolean => {
    const trimmed = sql.trim();
    const body = trimmed.endsWith(';') ? trimmed.slice(0, -1) : trimmed;
    return /;\s*\S/.test(body);
  };
  const run = async <T>(sql: string, params: readonly unknown[] = []) => {
    if (queryable.exec && params.length === 0 && isMultiStatement(sql)) {
      await queryable.exec(sql);
      return { rows: [] as T[], rowCount: 0 };
    }
    const result = (await queryable.query<T>(sql, params as unknown[])) as Result<T>;
    const affected = 'affectedRows' in result ? result.affectedRows : undefined;
    return { rows: result.rows, rowCount: affected ?? result.rows.length };
  };
  const client: SqlClient = {
    query: run,
    async withTransaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
      await run('BEGIN');
      try {
        const result = await fn(client);
        await run('COMMIT');
        return result;
      } catch (error) {
        await run('ROLLBACK');
        throw error;
      }
    }
  };
  return client;
}

export async function withRetry<T>(fn: () => Promise<T>, attempts = 3, baseDelayMs = 250): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, baseDelayMs * 2 ** attempt));
      }
    }
  }
  throw lastError;
}
