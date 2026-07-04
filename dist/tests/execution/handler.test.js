import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { handler } from '../../src/execution/handler.js';
// Setup mocks
vi.mock('../../src/auth/authenticator.js', () => ({
    authenticateRequest: vi.fn().mockResolvedValue({
        identityId: 'provider-1',
        identityType: 'provider',
        permissions: ['invoke'],
        apiKeyId: 'key-1',
    }),
}));
vi.mock('../../src/auth/authorizer.js', () => ({
    authorizeAction: vi.fn(),
    Action: { INVOKE: 'invoke' },
}));
vi.mock('../../src/registry/repository.js', () => ({
    getCapabilityById: vi.fn().mockResolvedValue({
        id: 'cap-1',
        provider_id: 'provider-1',
        name: 'test_cap',
        input_schema: { type: 'object', properties: {} },
        output_schema: { type: 'object', properties: {} },
        invocation_method: {
            path: '/test',
            baseUrl: 'https://api.example.com',
            method: 'POST',
            parameters: [],
            hasRequestBody: false,
        },
        current_version: 1,
    }),
    incrementSuccessCounter: vi.fn(),
    incrementFailureCounter: vi.fn(),
}));
vi.mock('../../src/execution/circuit_breaker.js', () => ({
    CapabilityCircuitBreaker: vi.fn().mockImplementation(() => ({
        checkCallAllowed: () => true,
        recordSuccess: () => { },
        recordFailure: () => { },
    })),
}));
vi.mock('../../src/permissions/policyEngine.js', () => ({
    evaluatePolicy: vi.fn().mockResolvedValue({
        decision: 'allow',
        matchedPolicyId: null,
        reason: 'allow by default',
        requiresApproval: false,
    }),
}));
vi.mock('../../src/common/db.js', () => ({
    getSql: vi.fn().mockReturnValue(vi.fn().mockResolvedValue([])),
}));
vi.mock('../../src/common/metrics.js', () => ({
    publishApiRequestMetric: vi.fn(),
    publishApiLatencyMetric: vi.fn(),
    publishInvocationSuccessMetric: vi.fn(),
}));
vi.mock('../../src/common/events.js', () => ({
    publishLifecycleEvent: vi.fn(),
}));
const mockFetch = vi.fn();
const originalFetch = globalThis.fetch;
describe('Execution Proxy Handler - Header Forwarding', () => {
    beforeEach(() => {
        mockFetch.mockReset();
        globalThis.fetch = mockFetch;
    });
    afterEach(() => {
        globalThis.fetch = originalFetch;
    });
    it('forwards target authorization using X-Auth-Target header', async () => {
        mockFetch.mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Map([['content-type', 'application/json']]),
            json: () => Promise.resolve({ data: 'success' }),
        });
        const event = {
            requestContext: { requestId: 'req-1' },
            httpMethod: 'POST',
            resource: '/v1/invoke/{capability_id}',
            pathParameters: { capability_id: 'cap-1' },
            headers: {
                'Authorization': 'ApiKey my-capos-key',
                'X-Auth-Target': 'Bearer target-token-value',
            },
            body: JSON.stringify({ parameters: {} }),
        };
        const res = await handler(event);
        expect(res.statusCode).toBe(200);
        expect(mockFetch).toHaveBeenCalledOnce();
        const [url, init] = mockFetch.mock.calls[0];
        expect(url).toBe('https://api.example.com/test');
        expect(init.headers).toHaveProperty('authorization', 'Bearer target-token-value');
    });
    it('does NOT leak platform credentials (Authorization / X-Api-Key) to the upstream', async () => {
        mockFetch.mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Map([['content-type', 'application/json']]),
            json: () => Promise.resolve({ data: 'success' }),
        });
        const event = {
            requestContext: { requestId: 'req-2' },
            httpMethod: 'POST',
            resource: '/v1/invoke/{capability_id}',
            pathParameters: { capability_id: 'cap-1' },
            headers: {
                'Authorization': 'ApiKey my-capos-key', // CapabilityOS platform key
                'X-Api-Key': 'gateway-usage-plan-key', // API Gateway key
            },
            body: JSON.stringify({ parameters: {} }),
        };
        const res = await handler(event);
        expect(res.statusCode).toBe(200);
        expect(mockFetch).toHaveBeenCalledOnce();
        const [url, init] = mockFetch.mock.calls[0];
        expect(url).toBe('https://api.example.com/test');
        // Platform credentials must not be forwarded to third-party upstreams.
        expect(init.headers).not.toHaveProperty('authorization');
        expect(init.headers).not.toHaveProperty('x-api-key');
    });
});
//# sourceMappingURL=handler.test.js.map