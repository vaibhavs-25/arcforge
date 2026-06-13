import postgres from 'postgres';
export interface DbConfig {
    host: string;
    port: number;
    database: string;
    username: string;
    password: string;
}
/**
 * Return the cached Sql client, creating it on first call.
 *
 * @param config  Optional explicit config; falls back to environment variables.
 */
export declare function getSql(config?: DbConfig): postgres.Sql;
/**
 * Gracefully close all connections in the pool.
 * Call this in Lambda teardown or at the end of standalone scripts.
 */
export declare function closeDb(): Promise<void>;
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
export declare const sql: postgres.Sql;
//# sourceMappingURL=db.d.ts.map