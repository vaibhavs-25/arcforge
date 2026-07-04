/**
 * Execute all migrations against the configured PostgreSQL database.
 *
 * Currently applies a single migration file:
 *   infrastructure/migrations/001_initial_schema.sql
 *
 * All statements are wrapped in a single transaction so that either
 * everything succeeds or nothing is committed.
 */
export declare function runMigrations(): Promise<void>;
//# sourceMappingURL=migration-runner.d.ts.map