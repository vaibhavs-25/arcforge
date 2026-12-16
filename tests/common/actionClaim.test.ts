import { describe, it, expect } from 'vitest';
import {
  validateClaim,
  computeClaimDigest,
  evaluateClaim,
  type ActionClaim,
} from '../../src/common/actionClaim.js';

// Unit coverage for the bounded-action-claim engine (v2):
//  - typed-claim shape validation (AJV): a malformed claim is rejected.
//  - claim digest: canonical, deterministic regardless of key order.
//  - evaluateClaim: bounds in/out of range, resourceId match/mismatch,
//    unknown field -> unverifiable (fail closed).

describe('actionClaim.validateClaim (shape)', () => {
  it('accepts a fully typed claim', () => {
    const claim: ActionClaim = {
      operation: 'charge',
      resourceIds: { '_body.order_id': 'ORD-789' },
      bounds: { '_body.amount': { min: 1, max: 5000 } },
      riskTier: 'medium',
    };
    expect(validateClaim(claim).valid).toBe(true);
  });

  it('rejects an unknown field', () => {
    expect(validateClaim({ bogus: true }).valid).toBe(false);
  });

  it('rejects a bad riskTier enum', () => {
    expect(validateClaim({ riskTier: 'extreme' }).valid).toBe(false);
  });

  it('rejects a non-object claim', () => {
    expect(validateClaim('nope').valid).toBe(false);
    expect(validateClaim(['array']).valid).toBe(false);
  });
});

describe('actionClaim.computeClaimDigest (canonical, deterministic)', () => {
  it('is stable regardless of key order', () => {
    const a = computeClaimDigest({ operation: 'charge', bounds: { '_body.amount': { max: 100 } }, riskTier: 'low' });
    const b = computeClaimDigest({ riskTier: 'low', bounds: { '_body.amount': { max: 100 } }, operation: 'charge' });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it('differs when the declared intent differs', () => {
    expect(computeClaimDigest({ bounds: { '_body.amount': { max: 100 } } })).not.toBe(computeClaimDigest({ bounds: { '_body.amount': { max: 200 } } }));
  });
});

describe('actionClaim.evaluateClaim (verify against the request)', () => {
  it('passes when a typed bound is in range', () => {
    const v = evaluateClaim({ bounds: { '_body.amount': { min: 1, max: 5000 } } }, { _body: { amount: 2000 } });
    expect(v.kind).toBe('ok');
  });

  it('denies when above the declared max', () => {
    const v = evaluateClaim({ bounds: { '_body.amount': { max: 100 } } }, { _body: { amount: 500 } });
    expect(v.kind).toBe('violation');
  });

  it('denies when below the declared min', () => {
    const v = evaluateClaim({ bounds: { '_body.amount': { min: 100 } } }, { _body: { amount: 50 } });
    expect(v.kind).toBe('violation');
  });

  it('matches a resourceId', () => {
    const v = evaluateClaim({ resourceIds: { '_body.order_id': 'ORD-789' } }, { _body: { order_id: 'ORD-789' } });
    expect(v.kind).toBe('ok');
  });

  it('denies a resourceId mismatch', () => {
    const v = evaluateClaim({ resourceIds: { '_body.order_id': 'ORD-789' } }, { _body: { order_id: 'ORD-000' } });
    expect(v.kind).toBe('violation');
  });

  it('routes an unresolvable claimed field to Review (unknown is not match)', () => {
    // The claim constrains a field the request does not carry at all.
    const v = evaluateClaim({ bounds: { '_body.amount': { max: 100 } } }, { _body: {} });
    expect(v.kind).toBe('unverifiable');
  });

  it('treats a present-but-non-finite number as a DENY, not unverifiable', () => {
    const v = evaluateClaim({ bounds: { '_body.amount': { max: 100 } } }, { _body: { amount: 'Infinity' } });
    expect(v.kind).toBe('violation');
  });

  it('deny outranks unverifiable when both occur', () => {
    const v = evaluateClaim(
      { bounds: { '_body.amount': { max: 100 } }, resourceIds: { '_body.missing': 'X' } },
      { _body: { amount: 500 } },
    );
    expect(v.kind).toBe('violation');
  });

  it('matches a destination via resourceIds (the old v1 destination use case)', () => {
    expect(evaluateClaim({ resourceIds: { '_body.destination': 'acct_X' } }, { _body: { destination: 'acct_X' } }).kind).toBe('ok');
    expect(evaluateClaim({ resourceIds: { '_body.destination': 'acct_X' } }, { _body: { destination: 'acct_Y' } }).kind).toBe('violation');
  });
});
