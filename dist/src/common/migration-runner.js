// ---------------------------------------------------------------------------
// Migration runner
// Requirement 1.4, 10.1: Reads 001_initial_schema.sql and applies it to the
// target PostgreSQL database via the shared connection utility.
//
// Can be invoked as a standalone script:
//   node dist/common/migration-runner.js
//
// Or imported and called programmatically:
//   import { runMigrations } from './migration-runner.js';
//   await runMigrations();
// ---------------------------------------------------------------------------
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { closeDb, getSql } from './db.js';
import { createLogger } from './logger.js';
// ---------------------------------------------------------------------------
// Path resolution — works for both ESM and compiled dist output
// ---------------------------------------------------------------------------
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
/**
 * Resolve the SQL file relative to this module.
 * Compiled layout:
 *   dist/
 *     common/migration-runner.js
 *     ...
 * Source layout:
 *   src/
 *     common/migration-runner.ts
 *   infrastructure/
 *     migrations/001_initial_schema.sql
 *
 * We walk up two levels (common → src/dist → project root) then into
 * infrastructure/migrations/.
 */
function resolveSqlPath(filename) {
    // __dirname is either src/common or dist/common
    const projectRoot = resolve(__dirname, '..', '..');
    return resolve(projectRoot, 'infrastructure', 'migrations', filename);
}
// ---------------------------------------------------------------------------
// runMigrations
// ---------------------------------------------------------------------------
/**
 * Execute all migrations against the configured PostgreSQL database.
 *
 * Currently applies a single migration file:
 *   infrastructure/migrations/001_initial_schema.sql
 *
 * All statements are wrapped in a single transaction so that either
 * everything succeeds or nothing is committed.
 */
export async function runMigrations() {
    const logger = createLogger('migration-runner', 'migration-runner');
    const sqlPath = resolveSqlPath('001_initial_schema.sql');
    logger.info('migration.start', 'Starting database migration', {
        migration_file: sqlPath,
    });
    let sqlContent;
    try {
        sqlContent = readFileSync(sqlPath, 'utf8');
    }
    catch (err) {
        logger.error('migration.read_error', 'Failed to read migration file', {
            migration_file: sqlPath,
            error: err instanceof Error ? err.message : String(err),
        });
        throw err;
    }
    const db = getSql();
    try {
        // Execute the entire migration file inside a single transaction.
        // `postgres` supports multi-statement queries via `unsafe()` which
        // bypasses prepared-statement parsing — necessary for DDL batches.
        await db.unsafe(sqlContent);
        logger.info('migration.success', 'Database migration completed successfully', {
            migration_file: sqlPath,
        });
    }
    catch (err) {
        logger.error('migration.failed', 'Database migration failed', {
            migration_file: sqlPath,
            error: err instanceof Error ? err.message : String(err),
        });
        throw err;
    }
}
// ---------------------------------------------------------------------------
// Standalone entry point
// ---------------------------------------------------------------------------
// Detect whether this module is being run directly (ESM equivalent of
// require.main === module).
const isMain = process.argv[1] !== undefined &&
    resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
    runMigrations()
        .then(() => {
        process.exit(0);
    })
        .catch((err) => {
        console.error('Migration failed:', err);
        process.exit(1);
    })
        .finally(() => {
        void closeDb();
    });
}
//# sourceMappingURL=migration-runner.js.map