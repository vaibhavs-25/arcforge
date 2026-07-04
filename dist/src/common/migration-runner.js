import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { closeDb, getSql } from './db.js';
import { createLogger } from './logger.js';
import { MIGRATIONS } from './migration-data.js';
export async function runMigrations() {
    const logger = createLogger('migration-runner', 'migration-runner');
    const db = getSql();
    logger.info('migration.start', 'Starting database migration batch');
    for (const migration of MIGRATIONS) {
        logger.info('migration.step', `Applying migration step: ${migration.name}`);
        try {
            await db.unsafe(migration.sql);
            logger.info('migration.step.success', `Migration step ${migration.name} completed successfully`);
        }
        catch (err) {
            logger.error('migration.step.failed', `Migration step ${migration.name} failed`, {
                error: err instanceof Error ? err.message : String(err),
            });
            throw err;
        }
    }
    logger.info('migration.success', 'All database migrations completed successfully');
}
// Standalone entry point
const isMain = typeof require !== 'undefined' && typeof module !== 'undefined'
    ? require.main === module
    : process.argv[1] !== undefined &&
        typeof import.meta !== 'undefined' &&
        import.meta.url !== undefined &&
        (() => {
            try {
                return resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
            }
            catch {
                return false;
            }
        })();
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