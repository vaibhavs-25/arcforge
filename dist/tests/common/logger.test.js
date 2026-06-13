import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createLogger } from '../../src/common/logger.js';
describe('Logger', () => {
    let output = [];
    let writeSpy;
    beforeEach(() => {
        output = [];
        writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
            output.push(typeof chunk === 'string' ? chunk : chunk.toString());
            return true;
        });
    });
    afterEach(() => {
        writeSpy.mockRestore();
        delete process.env['LOG_LEVEL'];
    });
    function lastEntry() {
        const last = output[output.length - 1];
        return JSON.parse(last);
    }
    it('emits structured JSON for info', () => {
        const logger = createLogger('req-123');
        logger.info('test.event', 'Hello world');
        const entry = lastEntry();
        expect(entry['log_level']).toBe('INFO');
        expect(entry['event_type']).toBe('test.event');
        expect(entry['message']).toBe('Hello world');
        expect(entry['request_id']).toBe('req-123');
        expect(typeof entry['timestamp']).toBe('string');
        expect(typeof entry['trace_id']).toBe('string');
    });
    it('includes all required fields per Requirement 12.1', () => {
        const logger = createLogger('req-456', 'registry');
        logger.warn('some.event', 'A warning');
        const entry = lastEntry();
        const required = ['timestamp', 'request_id', 'trace_id', 'log_level', 'event_type', 'message'];
        for (const field of required) {
            expect(entry).toHaveProperty(field);
        }
    });
    it('includes extra fields merged into the entry', () => {
        const logger = createLogger('req-789');
        logger.error('db.error', 'Query failed', { table: 'capabilities', query_ms: 45 });
        const entry = lastEntry();
        expect(entry['table']).toBe('capabilities');
        expect(entry['query_ms']).toBe(45);
    });
    it('generationFailure logs required fields (Req 12.5)', () => {
        const logger = createLogger('req-000');
        logger.generationFailure({
            failureReason: 'parse failed',
            failedStep: 'Parse Lambda',
            specId: 'spec-abc-123',
        });
        const entry = lastEntry();
        expect(entry['log_level']).toBe('ERROR');
        expect(entry['event_type']).toBe('generation.failed');
        expect(entry['failed_step']).toBe('Parse Lambda');
        expect(entry['spec_id']).toBe('spec-abc-123');
        expect(entry['message']).toBe('parse failed');
    });
    it('respects LOG_LEVEL env var — suppresses DEBUG below INFO', () => {
        process.env['LOG_LEVEL'] = 'INFO';
        const logger = createLogger('req-debug');
        logger.debug('debug.event', 'should be suppressed');
        expect(output).toHaveLength(0);
    });
    it('emits DEBUG when LOG_LEVEL=DEBUG', () => {
        process.env['LOG_LEVEL'] = 'DEBUG';
        const logger = createLogger('req-debug2');
        logger.debug('debug.event', 'should appear');
        expect(output).toHaveLength(1);
    });
    it('timestamp is a valid ISO 8601 date', () => {
        const logger = createLogger('req-ts');
        logger.info('ts.check', 'checking timestamp');
        const entry = lastEntry();
        const ts = new Date(entry['timestamp']);
        expect(isNaN(ts.getTime())).toBe(false);
    });
});
//# sourceMappingURL=logger.test.js.map