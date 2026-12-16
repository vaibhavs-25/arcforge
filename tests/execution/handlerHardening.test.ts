import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { handler } from '../../src/execution/handler.js';
import type { APIGatewayProxyEvent } from 'aws-lambda';

// Hardening coverage for the execution proxy:
//  - agentId trust: policy selection uses the AUTHENTICATED identity, never a
//    body-supplied agentId.
//  - requires_idempotency_key: a side-effecting capability that opts in is denied
//    without an idempotency key.
//  - default-deny posture (now the default): NO_POLICY is denied unless opted out
//    via a per-capability default_allow flag or the POLICY_DEFAULT_ALLOW env.
//    default_deny / POLICY_DEFAULT_DENY still force deny (deny beats allow).
//  - bounded action claims: the actual request must not exceed the declared claim.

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

const baseCapability = {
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
const NO_POLICY = { decision: 'no_policy', matchedPolicyId: null, reason: 'no matching policy', requiresApproval: false };

const mockFetch = vi.fn();
const originalFetch = globalThis.fetch;

function okFetch() {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    headers: new Map([['content-type', 'application/json']]),
    json: () => Promise.resolve({ data: 'success' }),
  });
}

function makeEvent(body: unknown, headers: Record<string, string> = {}): APIGatewayProxyEvent {
  return {
    requestContext: { requestId: 'req-hardening' },
    httpMethod: 'POST',
    resource: '/v1/invoke/{capability_id}',
    pathParameters: { capability_id: 'cap-1' },
    headers: { Authorization: 'ApiKey my-capos-key', ...headers },
    body: JSON.stringify(body),
  } as unknown as APIGatewayProxyEvent;
}

describe('Execution Proxy Handler - Hardening', () => {
  beforeEach(async () => {
    mockFetch.mockReset();
    globalThis.fetch = mockFetch;
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValue({ ...baseCapability });
    const { evaluatePolicy } = await import('../../src/permissions/policyEngine.js');
    (evaluatePolicy as any).mockResolvedValue(ALLOW);
    delete process.env['POLICY_DEFAULT_DENY'];
    delete process.env['POLICY_DEFAULT_ALLOW'];
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete process.env['POLICY_DEFAULT_DENY'];
    delete process.env['POLICY_DEFAULT_ALLOW'];
  });

  // --- agentId trust ---------------------------------------------------------
  it('selects policy by the authenticated identity, ignoring a body-supplied agentId', async () => {
    okFetch();
    const { evaluatePolicy } = await import('../../src/permissions/policyEngine.js');
    (evaluatePolicy as any).mockClear();

    const res = await handler(makeEvent({ parameters: {}, agentId: 'some-other-privileged-agent' }));

    expect(res.statusCode).toBe(200);
    expect((evaluatePolicy as any).mock.calls[0][1].agentId).toBe('provider-1');
  });

  // --- requires_idempotency_key ---------------------------------------------
  it('denies a side-effecting call with no idempotency key when the capability requires one', async () => {
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValueOnce({ ...baseCapability, requires_idempotency_key: true });

    const res = await handler(makeEvent({ parameters: {} }));

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error.code).toBe('IDEMPOTENCY_REQUIRED');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('allows the call when the required idempotency key is present', async () => {
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValueOnce({ ...baseCapability, requires_idempotency_key: true });
    okFetch();

    const res = await handler(makeEvent({ parameters: {} }, { 'Idempotency-Key': 'idem-123' }));

    expect(res.statusCode).toBe(200);
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it('does not require an idempotency key when the flag is unset (default behavior)', async () => {
    okFetch();
    const res = await handler(makeEvent({ parameters: {} }));
    expect(res.statusCode).toBe(200);
  });

  // --- default-deny posture (now the default) --------------------------------
  it('denies a NO_POLICY call by default (fail closed, no flags set)', async () => {
    const { evaluatePolicy } = await import('../../src/permissions/policyEngine.js');
    (evaluatePolicy as any).mockResolvedValueOnce(NO_POLICY);

    const res = await handler(makeEvent({ parameters: {} }));

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe('POLICY_DENIED');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('still denies a NO_POLICY call when the legacy POLICY_DEFAULT_DENY is enabled', async () => {
    process.env['POLICY_DEFAULT_DENY'] = 'true';
    const { evaluatePolicy } = await import('../../src/permissions/policyEngine.js');
    (evaluatePolicy as any).mockResolvedValueOnce(NO_POLICY);

    const res = await handler(makeEvent({ parameters: {} }));

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe('POLICY_DENIED');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('denies a NO_POLICY call when the capability sets default_deny, even without the env flag', async () => {
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValueOnce({ ...baseCapability, default_deny: true });
    const { evaluatePolicy } = await import('../../src/permissions/policyEngine.js');
    (evaluatePolicy as any).mockResolvedValueOnce(NO_POLICY);

    const res = await handler(makeEvent({ parameters: {} }));

    expect(res.statusCode).toBe(403);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  // --- default-allow opt-out -------------------------------------------------
  it('allows a NO_POLICY call when the capability sets default_allow (opt-out)', async () => {
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValueOnce({ ...baseCapability, default_allow: true });
    const { evaluatePolicy } = await import('../../src/permissions/policyEngine.js');
    (evaluatePolicy as any).mockResolvedValueOnce(NO_POLICY);
    okFetch();

    const res = await handler(makeEvent({ parameters: {} }));

    expect(res.statusCode).toBe(200);
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it('allows a NO_POLICY call when the global POLICY_DEFAULT_ALLOW env is set', async () => {
    process.env['POLICY_DEFAULT_ALLOW'] = 'true';
    const { evaluatePolicy } = await import('../../src/permissions/policyEngine.js');
    (evaluatePolicy as any).mockResolvedValueOnce(NO_POLICY);
    okFetch();

    const res = await handler(makeEvent({ parameters: {} }));

    expect(res.statusCode).toBe(200);
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  // --- precedence: deny beats allow ------------------------------------------
  it('denies when default_deny and default_allow are both set (deny beats allow)', async () => {
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValueOnce({ ...baseCapability, default_deny: true, default_allow: true });
    const { evaluatePolicy } = await import('../../src/permissions/policyEngine.js');
    (evaluatePolicy as any).mockResolvedValueOnce(NO_POLICY);

    const res = await handler(makeEvent({ parameters: {} }));

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe('POLICY_DENIED');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('denies when default_deny is set even if POLICY_DEFAULT_ALLOW env is on (deny beats allow)', async () => {
    process.env['POLICY_DEFAULT_ALLOW'] = 'true';
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValueOnce({ ...baseCapability, default_deny: true });
    const { evaluatePolicy } = await import('../../src/permissions/policyEngine.js');
    (evaluatePolicy as any).mockResolvedValueOnce(NO_POLICY);

    const res = await handler(makeEvent({ parameters: {} }));

    expect(res.statusCode).toBe(403);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('denies when POLICY_DEFAULT_DENY and POLICY_DEFAULT_ALLOW are both set (deny wins)', async () => {
    process.env['POLICY_DEFAULT_DENY'] = 'true';
    process.env['POLICY_DEFAULT_ALLOW'] = 'true';
    const { evaluatePolicy } = await import('../../src/permissions/policyEngine.js');
    (evaluatePolicy as any).mockResolvedValueOnce(NO_POLICY);

    const res = await handler(makeEvent({ parameters: {} }));

    expect(res.statusCode).toBe(403);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('per-capability default_allow proceeds even when POLICY_DEFAULT_ALLOW env is unset', async () => {
    // Confirms the per-capability flag stands on its own, not reliant on the env.
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValueOnce({ ...baseCapability, default_allow: true });
    const { evaluatePolicy } = await import('../../src/permissions/policyEngine.js');
    (evaluatePolicy as any).mockResolvedValueOnce(NO_POLICY);
    okFetch();

    const res = await handler(makeEvent({ parameters: {} }));

    expect(res.statusCode).toBe(200);
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  // --- bounded action claims -------------------------------------------------
  it('denies when the actual amount exceeds the declared claim', async () => {
    const res = await handler(makeEvent({
      parameters: { _body: { amount: 500 } },
      claim: { bounds: { '_body.amount': { max: 100 } } },
    }));

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe('CLAIM_EXCEEDED');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('allows when the actual amount is within the declared claim', async () => {
    okFetch();
    const res = await handler(makeEvent({
      parameters: { _body: { amount: 50 } },
      claim: { bounds: { '_body.amount': { max: 100 } } },
    }));

    expect(res.statusCode).toBe(200);
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it('denies when the actual destination does not match the declared claim', async () => {
    const res = await handler(makeEvent({
      parameters: { _body: { destination: 'acct_ATTACKER' } },
      claim: { resourceIds: { '_body.destination': 'acct_EXPECTED' } },
    }));

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe('CLAIM_EXCEEDED');
  });

  it('denies a non-finite amount against a declared claim (fail closed)', async () => {
    const res = await handler(makeEvent({
      parameters: { _body: { amount: 'Infinity' } },
      claim: { bounds: { '_body.amount': { max: 100 } } },
    }));

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe('CLAIM_EXCEEDED');
  });
});
