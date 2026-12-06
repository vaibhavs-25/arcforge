import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { handler } from '../../src/execution/handler.js';
import type { APIGatewayProxyEvent } from 'aws-lambda';
import { setFactResolver } from '../../src/execution/factVerification.js';
import { FactResolver } from '../../src/factsource/factResolver.js';
import { MapFactSourceRegistry } from '../../src/factsource/registry.js';
import { InMemoryFactSource } from '../../src/factsource/adapters/inMemoryFactSource.js';
import type { FactRule } from '../../src/permissions/factRule.js';

// Server-held facts — handler integration. Mirrors the claims v2 handler test
// setup (everything mocked; no DB, no network). A FactResolver backed by
// InMemoryFactSource is injected via setFactResolver.

vi.mock('../../src/auth/authenticator.js', () => ({
  authenticateRequest: vi.fn().mockResolvedValue({
    identityId: 'tenant-1',
    identityType: 'provider',
    permissions: ['invoke'],
    apiKeyId: 'key-1',
  }),
}));

vi.mock('../../src/auth/authorizer.js', () => ({
  authorizeAction: vi.fn(),
  Action: { INVOKE: 'invoke' },
}));

const baseCapability = {
  id: 'cap-1',
  provider_id: 'tenant-1',
  name: 'refund_payment',
  input_schema: { type: 'object', properties: {} },
  output_schema: { type: 'object', properties: {} },
  invocation_method: {
    path: '/refunds',
    baseUrl: 'https://api.example.com',
    method: 'POST',
    parameters: [],
    hasRequestBody: true,
  },
  current_version: 1,
};

vi.mock('../../src/registry/repository.js', () => ({
  getCapabilityById: vi.fn(),
  incrementSuccessCounter: vi.fn(),
  incrementFailureCounter: vi.fn(),
}));

vi.mock('../../src/execution/circuit_breaker.js', () => ({
  CapabilityCircuitBreaker: vi.fn().mockImplementation(() => ({
    checkCallAllowed: () => true,
    recordSuccess: () => {},
    recordFailure: () => {},
  })),
}));

vi.mock('../../src/permissions/policyEngine.js', () => ({
  evaluatePolicy: vi.fn(),
}));

vi.mock('../../src/permissions/approvalRepository.js', () => ({
  getValidApproval: vi.fn(),
  hasStaleApproval: vi.fn(),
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

const ALLOW = { decision: 'allow', matchedPolicyId: null, reason: 'allow', requiresApproval: false };

const mockFetch = vi.fn();
const originalFetch = globalThis.fetch;

function okFetch() {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    headers: new Map([['content-type', 'application/json']]),
    json: () => Promise.resolve({ data: 'refunded' }),
  });
}

function makeEvent(body: unknown): APIGatewayProxyEvent {
  return {
    requestContext: { requestId: 'req-facts' },
    httpMethod: 'POST',
    resource: '/v1/invoke/{capability_id}',
    pathParameters: { capability_id: 'cap-1' },
    headers: { Authorization: 'ApiKey my-capos-key' },
    body: JSON.stringify(body),
  } as unknown as APIGatewayProxyEvent;
}

// A refund-shaped rule: the requested amount must not exceed the order's
// server-held refundable ceiling, the order must belong to the caller's tenant,
// and the destination account must match the order's on-file account.
const refundRule: FactRule = {
  factLookups: [{ alias: 'order', lookup: 'orders', keyField: '_body.order_id' }],
  checks: [
    { left: { from: 'request', ref: '_body.amount' }, op: 'lte', right: { from: 'fact', ref: 'order.refundable_amount' } },
    { left: { from: 'fact', ref: 'order.owner_tenant' }, op: 'eq', right: { from: 'context', ref: 'caller.tenant_id' } },
    { left: { from: 'request', ref: '_body.destination' }, op: 'eq', right: { from: 'fact', ref: 'order.account' } },
  ],
  onUnverifiable: 'review',
};

function withFacts(data: Record<string, Record<string, unknown>>) {
  const source = new InMemoryFactSource(data as any);
  const registry = new MapFactSourceRegistry({ orders: source });
  setFactResolver(new FactResolver(registry, { timeoutMs: 100, backoffMs: 1 }));
}

// Wire a resolver whose `orders` source keeps failing transiently, so the
// resolver exhausts its retries and the order fact resolves to unknown with
// cause 'unavailable' (a source outage, not a definitive not-found).
function withUnreachableSource() {
  const source = new InMemoryFactSource({}, { script: ['transient', 'transient', 'transient'] });
  const registry = new MapFactSourceRegistry({ orders: source });
  setFactResolver(new FactResolver(registry, { timeoutMs: 100, backoffMs: 1, maxRetries: 2 }));
}

describe('Execution Proxy Handler - Server-held facts', () => {
  beforeEach(async () => {
    mockFetch.mockReset();
    globalThis.fetch = mockFetch;
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValue({ ...baseCapability });
    const { evaluatePolicy } = await import('../../src/permissions/policyEngine.js');
    (evaluatePolicy as any).mockResolvedValue(ALLOW);
    const { getValidApproval, hasStaleApproval } = await import('../../src/permissions/approvalRepository.js');
    (getValidApproval as any).mockResolvedValue(undefined);
    (hasStaleApproval as any).mockResolvedValue(false);
    setFactResolver(null);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setFactResolver(null);
  });

  it('behaves exactly as before for a capability WITHOUT fact_rules (forwarded)', async () => {
    okFetch();
    const res = await handler(makeEvent({ parameters: { _body: { amount: 5000, order_id: 'ORD-1', destination: 'acct_1' } } }));
    expect(res.statusCode).toBe(200);
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it('allows a matching request against the facts (forwarded)', async () => {
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValue({ ...baseCapability, fact_rules: [refundRule] });
    withFacts({ 'ORD-1': { refundable_amount: 5000, owner_tenant: 'tenant-1', account: 'acct_1' } });
    okFetch();

    const res = await handler(makeEvent({
      parameters: { _body: { amount: 4000, order_id: 'ORD-1', destination: 'acct_1' } },
    }));

    expect(res.statusCode).toBe(200);
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it('denies a destination mismatch with FACT_CHECK_FAILED', async () => {
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValue({ ...baseCapability, fact_rules: [refundRule] });
    withFacts({ 'ORD-1': { refundable_amount: 5000, owner_tenant: 'tenant-1', account: 'acct_1' } });

    const res = await handler(makeEvent({
      parameters: { _body: { amount: 4000, order_id: 'ORD-1', destination: 'acct_ATTACKER' } },
    }));

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe('FACT_CHECK_FAILED');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('denies an amount over the refundable ceiling with FACT_CHECK_FAILED', async () => {
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValue({ ...baseCapability, fact_rules: [refundRule] });
    withFacts({ 'ORD-1': { refundable_amount: 5000, owner_tenant: 'tenant-1', account: 'acct_1' } });

    const res = await handler(makeEvent({
      parameters: { _body: { amount: 9000, order_id: 'ORD-1', destination: 'acct_1' } },
    }));

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe('FACT_CHECK_FAILED');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('routes an unknown fact to the Review tier (approval required) by default', async () => {
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValue({ ...baseCapability, fact_rules: [refundRule] });
    // ORD-404 is not in the mock store -> the order fact is unknown.
    withFacts({ 'ORD-1': { refundable_amount: 5000, owner_tenant: 'tenant-1', account: 'acct_1' } });

    const res = await handler(makeEvent({
      parameters: { _body: { amount: 4000, order_id: 'ORD-404', destination: 'acct_1' } },
    }));

    expect(res.statusCode).toBe(202);
    expect(JSON.parse(res.body).status).toBe('approval_required');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('denies an unknown fact when onUnverifiable is "deny" (FACT_UNVERIFIABLE)', async () => {
    const denyRule: FactRule = { ...refundRule, onUnverifiable: 'deny' };
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValue({ ...baseCapability, fact_rules: [denyRule] });
    withFacts({ 'ORD-1': { refundable_amount: 5000, owner_tenant: 'tenant-1', account: 'acct_1' } });

    const res = await handler(makeEvent({
      parameters: { _body: { amount: 4000, order_id: 'ORD-404', destination: 'acct_1' } },
    }));

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe('FACT_UNVERIFIABLE');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('denies with FACT_SOURCE_UNAVAILABLE when the source is unreachable and onUnverifiable is "deny"', async () => {
    const denyRule: FactRule = { ...refundRule, onUnverifiable: 'deny' };
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValue({ ...baseCapability, fact_rules: [denyRule] });
    // The source keeps failing transiently -> retries exhaust -> unavailable.
    withUnreachableSource();

    const res = await handler(makeEvent({
      parameters: { _body: { amount: 4000, order_id: 'ORD-1', destination: 'acct_1' } },
    }));

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe('FACT_SOURCE_UNAVAILABLE');
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
