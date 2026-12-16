import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { handler } from '../../src/execution/handler.js';
import type { APIGatewayProxyEvent } from 'aws-lambda';
import { computeClaimDigest } from '../../src/common/actionClaim.js';

// Bounded action claims v2 — handler-level coverage:
//  - typed-claim bounds (in/out of range), resourceId match/mismatch.
//  - unknown claimed field -> Review (APPROVAL_REQUIRED), fail closed.
//  - requires_claim with no claim -> CLAIM_REQUIRED.
//  - malformed claim -> 400.
//  - approval claim-digest binding: approve one claim, execute a different claim
//    -> blocked (stale), execute the approved claim -> allowed.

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
const APPROVAL_REQUIRED = { decision: 'approval_required', matchedPolicyId: 'pol-1', reason: 'needs approval', requiresApproval: true };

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
    requestContext: { requestId: 'req-claims-v2' },
    httpMethod: 'POST',
    resource: '/v1/invoke/{capability_id}',
    pathParameters: { capability_id: 'cap-1' },
    headers: { Authorization: 'ApiKey my-capos-key', ...headers },
    body: JSON.stringify(body),
  } as unknown as APIGatewayProxyEvent;
}

describe('Execution Proxy Handler - Bounded Action Claims v2', () => {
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
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  // --- typed bounds ----------------------------------------------------------
  it('allows a call within a typed bound', async () => {
    okFetch();
    const res = await handler(makeEvent({
      parameters: { _body: { amount: 2000 } },
      claim: { bounds: { '_body.amount': { min: 1, max: 5000 } } },
    }));
    expect(res.statusCode).toBe(200);
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it('denies a call outside a typed bound', async () => {
    const res = await handler(makeEvent({
      parameters: { _body: { amount: 9000 } },
      claim: { bounds: { '_body.amount': { max: 5000 } } },
    }));
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe('CLAIM_EXCEEDED');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  // --- resourceIds -----------------------------------------------------------
  it('allows a matching resourceId', async () => {
    okFetch();
    const res = await handler(makeEvent({
      parameters: { _body: { order_id: 'ORD-789' } },
      claim: { resourceIds: { '_body.order_id': 'ORD-789' } },
    }));
    expect(res.statusCode).toBe(200);
  });

  it('denies a resourceId mismatch', async () => {
    const res = await handler(makeEvent({
      parameters: { _body: { order_id: 'ORD-000' } },
      claim: { resourceIds: { '_body.order_id': 'ORD-789' } },
    }));
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe('CLAIM_EXCEEDED');
  });

  // --- unknown is not match -> Review ---------------------------------------
  it('routes an unresolvable claimed field to the Review tier (approval required)', async () => {
    const res = await handler(makeEvent({
      parameters: { _body: {} },
      claim: { bounds: { '_body.amount': { max: 5000 } } },
    }));
    expect(res.statusCode).toBe(202);
    expect(JSON.parse(res.body).status).toBe('approval_required');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  // --- requires_claim --------------------------------------------------------
  it('denies with CLAIM_REQUIRED when the capability requires a claim and none is present', async () => {
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValueOnce({ ...baseCapability, requires_claim: true });

    const res = await handler(makeEvent({ parameters: { _body: { amount: 10 } } }));

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error.code).toBe('CLAIM_REQUIRED');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('allows a requires_claim capability when a satisfied claim is present', async () => {
    const { getCapabilityById } = await import('../../src/registry/repository.js');
    (getCapabilityById as any).mockResolvedValueOnce({ ...baseCapability, requires_claim: true });
    okFetch();

    const res = await handler(makeEvent({
      parameters: { _body: { amount: 10 } },
      claim: { bounds: { '_body.amount': { max: 100 } } },
    }));

    expect(res.statusCode).toBe(200);
  });

  it('leaves claims optional when requires_claim is false (unchanged behavior)', async () => {
    okFetch();
    const res = await handler(makeEvent({ parameters: { _body: { amount: 10 } } }));
    expect(res.statusCode).toBe(200);
  });

  // --- malformed claim -------------------------------------------------------
  it('rejects a malformed claim with 400', async () => {
    const res = await handler(makeEvent({
      parameters: { _body: { amount: 10 } },
      claim: { riskTier: 'extreme' },
    }));
    expect(res.statusCode).toBe(400);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  // --- approval claim-digest binding ----------------------------------------
  it('binds the claim digest into approvals: approve one claim, execute a different claim -> blocked', async () => {
    const { evaluatePolicy } = await import('../../src/permissions/policyEngine.js');
    const { getValidApproval, hasStaleApproval } = await import('../../src/permissions/approvalRepository.js');

    // A human approved claim A only; the approval is bound to A's digest.
    const claimA = { bounds: { '_body.amount': { max: 100 } } };
    const claimB = { bounds: { '_body.amount': { max: 200 } } }; // same shape, different declared intent
    const approvedDigest = computeClaimDigest(claimA as any);

    (getValidApproval as any).mockImplementation((_sql: unknown, p: { claimDigest?: string | null }) =>
      Promise.resolve(p.claimDigest === approvedDigest ? { id: 'appr-1' } : undefined),
    );
    (hasStaleApproval as any).mockResolvedValue(true);

    // Executing the DIFFERENT claim (B): policy gates on approval, digest B has no
    // matching approval -> stays gated (stale), never executes.
    (evaluatePolicy as any).mockResolvedValueOnce(APPROVAL_REQUIRED);
    const blocked = await handler(makeEvent({ parameters: { _body: { amount: 50 } }, claim: claimB }));
    expect(blocked.statusCode).toBe(202);
    expect(JSON.parse(blocked.body).status).toBe('approval_required');
    expect(mockFetch).not.toHaveBeenCalled();

    // Executing the APPROVED claim (A): digest matches the approval -> proceeds.
    (evaluatePolicy as any).mockResolvedValueOnce(APPROVAL_REQUIRED);
    okFetch();
    const allowed = await handler(makeEvent({ parameters: { _body: { amount: 50 } }, claim: claimA }));
    expect(allowed.statusCode).toBe(200);
    expect(mockFetch).toHaveBeenCalledOnce();
  });
});
