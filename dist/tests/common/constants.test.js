import { describe, it, expect } from 'vitest';
import { CapabilityConstraints, SearchConstraints, GenerationConstraints, InvocationConstraints, RateLimitConstraints, AuthConstraints, MaintenanceStatus, EventBridgeConstants, ObservabilityConstants, } from '../../src/common/constants.js';
describe('CapabilityConstraints', () => {
    it('name max length is 128', () => {
        expect(CapabilityConstraints.NAME_MAX_LENGTH).toBe(128);
    });
    it('name regex accepts valid names', () => {
        const r = CapabilityConstraints.NAME_REGEX;
        expect(r.test('my-capability_1')).toBe(true);
        expect(r.test('A')).toBe(true);
    });
    it('name regex rejects invalid names', () => {
        const r = CapabilityConstraints.NAME_REGEX;
        expect(r.test('_starts-with-underscore')).toBe(false);
        expect(r.test('-starts-with-dash')).toBe(false);
        expect(r.test('')).toBe(false);
    });
    it('initial reliability score is 1.0', () => {
        expect(CapabilityConstraints.INITIAL_RELIABILITY_SCORE).toBe(1.0);
    });
    it('initial maintenance status is active', () => {
        expect(CapabilityConstraints.INITIAL_MAINTENANCE_STATUS).toBe('active');
    });
    it('schema max bytes is 1 MB', () => {
        expect(CapabilityConstraints.SCHEMA_MAX_BYTES).toBe(1_048_576);
    });
    it('metadata max bytes is 16 KB', () => {
        expect(CapabilityConstraints.METADATA_MAX_BYTES).toBe(16_384);
    });
});
describe('SearchConstraints', () => {
    it('default page size is 20', () => {
        expect(SearchConstraints.DEFAULT_PAGE_SIZE).toBe(20);
    });
    it('max page size is 50', () => {
        expect(SearchConstraints.MAX_PAGE_SIZE).toBe(50);
    });
    it('minimum similarity score is 0.7', () => {
        expect(SearchConstraints.MIN_SIMILARITY_SCORE).toBe(0.7);
    });
    it('hybrid weights sum to 1.0', () => {
        expect(SearchConstraints.BM25_WEIGHT + SearchConstraints.SEMANTIC_WEIGHT).toBeCloseTo(1.0);
    });
});
describe('GenerationConstraints', () => {
    it('spec max is 10 MB', () => {
        expect(GenerationConstraints.SPEC_MAX_BYTES).toBe(10_485_760);
    });
    it('tool name max length is 64', () => {
        expect(GenerationConstraints.TOOL_NAME_MAX_LENGTH).toBe(64);
    });
    it('tool description max length is 200', () => {
        expect(GenerationConstraints.TOOL_DESCRIPTION_MAX_LENGTH).toBe(200);
    });
    it('external ref timeout is 30s', () => {
        expect(GenerationConstraints.EXTERNAL_REF_TIMEOUT_MS).toBe(30_000);
    });
});
describe('InvocationConstraints', () => {
    it('max total timeout is 30s', () => {
        expect(InvocationConstraints.MAX_TOTAL_TIMEOUT_MS).toBe(30_000);
    });
    it('max overhead is 500ms', () => {
        expect(InvocationConstraints.MAX_OVERHEAD_MS).toBe(500);
    });
});
describe('RateLimitConstraints', () => {
    it('invocation limit is 100 req/s', () => {
        expect(RateLimitConstraints.INVOCATION_RATE_LIMIT_PER_SECOND).toBe(100);
    });
    it('generation limit is 10 req/min', () => {
        expect(RateLimitConstraints.GENERATION_RATE_LIMIT_PER_MINUTE).toBe(10);
    });
    it('burst limit is 200', () => {
        expect(RateLimitConstraints.INVOCATION_BURST_LIMIT).toBe(200);
    });
});
describe('AuthConstraints', () => {
    it('API key min length is 32', () => {
        expect(AuthConstraints.API_KEY_MIN_LENGTH).toBe(32);
    });
});
describe('MaintenanceStatus', () => {
    it('has three statuses', () => {
        expect(MaintenanceStatus.ACTIVE).toBe('active');
        expect(MaintenanceStatus.DEPRECATED).toBe('deprecated');
        expect(MaintenanceStatus.RETIRED).toBe('retired');
    });
});
describe('EventBridgeConstants', () => {
    it('uses correct event source', () => {
        expect(EventBridgeConstants.EVENT_SOURCE).toBe('capabilityos.registry');
    });
    it('delivery timeout is 5s', () => {
        expect(EventBridgeConstants.EVENT_DELIVERY_TIMEOUT_MS).toBe(5_000);
    });
});
describe('ObservabilityConstants', () => {
    it('X-Ray sampling rate is 100%', () => {
        expect(ObservabilityConstants.XRAY_SAMPLING_RATE).toBe(1.0);
    });
    it('metric aggregation is 60s', () => {
        expect(ObservabilityConstants.METRIC_AGGREGATION_SECONDS).toBe(60);
    });
});
//# sourceMappingURL=constants.test.js.map