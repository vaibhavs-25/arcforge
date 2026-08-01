// ---------------------------------------------------------------------------
// Database connection utility
// Requirement 1.4, 10.1: PostgreSQL connection via `postgres` npm package
// with connection pooling, suitable for Lambda warm-invocation reuse.
//
// Credentials are read from environment variables injected by Lambda.
// When using Secrets Manager (DB_SECRET_ARN), the secret JSON is expanded
// into individual env vars by the Lambda environment or a wrapper script:
//   { host, port, username, password, dbname }
// → DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME
// ---------------------------------------------------------------------------

import postgres from 'postgres';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DbConfig {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
}

// ---------------------------------------------------------------------------
// Singleton — reused across Lambda warm invocations
// ---------------------------------------------------------------------------

let _sql: postgres.Sql | null = null;

/**
 * Return the cached Sql client, creating it on first call.
 *
 * @param config  Optional explicit config; falls back to environment variables.
 */
export function getSql(config?: DbConfig): postgres.Sql {
  if (_sql) return _sql;

  const host     = config?.host     ?? process.env['DB_HOST']     ?? 'localhost';
  const port     = config?.port     ?? Number(process.env['DB_PORT']     ?? 5432);
  const database = config?.database ?? process.env['DB_NAME']     ?? 'capabilityos';
  const username = config?.username ?? process.env['DB_USER']     ?? 'postgres';
  const password = config?.password ?? process.env['DB_PASSWORD'] ?? '';

  const isLocalhost = host === 'localhost' || host === '127.0.0.1';
  // Cloud SQL on Cloud Run connects over a Unix socket (host = /cloudsql/…);
  // sockets don't use TLS. Only require SSL for real TCP hosts.
  const isSocket = host.startsWith('/');

  _sql = postgres({
    host,
    port,
    database,
    username,
    password,
    ssl: isLocalhost || isSocket ? false : 'require',
    // Connection pool — capped low for Lambda (shared nothing per container)
    max: 5,
    // Release idle connections after 20 s so the pool doesn't hold DB slots
    // between Lambda invocations that are kept warm but not actively handling
    // requests.
    idle_timeout: 20,
    // Abort new connection attempts after 10 s to surface misconfiguration
    // quickly rather than hanging until Lambda timeout.
    connect_timeout: 10,
    // Disable prepared-statement caching: Lambda containers may be recycled
    // at any time, which would leave dangling prepared statements on the
    // server side.
    prepare: false,
  });

  return _sql;
}

/**
 * Gracefully close all connections in the pool.
 * Call this in Lambda teardown or at the end of standalone scripts.
 */
export async function closeDb(): Promise<void> {
  if (_sql) {
    await _sql.end();
    _sql = null;
  }
}

/**
 * Convenience tagged-template helper bound to the singleton connection.
 *
 * Usage:
 *   import { sql } from './db.js';
 *   const rows = await sql`SELECT * FROM providers WHERE id = ${id}`;
 *
 * Note: Because `getSql()` is lazy, `sql` itself is also lazy — the first
 * call to the tag will initialise the pool from environment variables.
 */
export const sql: postgres.Sql = new Proxy({} as postgres.Sql, {
  get(_target, prop) {
    const instance = getSql();
    const value = (instance as unknown as Record<string | symbol, unknown>)[prop];
    if (typeof value === 'function') {
      return (value as Function).bind(instance);
    }
    return value;
  },
  apply(_target, _thisArg, args: unknown[]) {
    const instance = getSql();
    return (instance as unknown as (...a: unknown[]) => unknown)(...args);
  },
});
