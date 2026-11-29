import { describe, it, expect } from 'vitest';
import { evaluateConditions } from '../../src/permissions/policyEngine.js';

// Hardening coverage for the policy engine:
//  1. Ordering comparisons (lt/lte/gt/gte) must fail closed on non-finite
//     actuals (Infinity / -Infinity / NaN), so a numeric guardrail cannot be
//     bypassed. Finite numbers and numeric strings keep their behavior.
//  2. not_host_in / not_domain_in: deny-style negations of the URL/email
//     allowlists, failing closed on unparseable values.

describe('policyEngine - non-finite ordering (fail closed)', () => {
  // Upper-bound guardrail, as used by an ALLOW policy ("only allow amount <= cap").
  const upperBound = [{ field: '_body.amount', operator: 'lte' as const, value: 50000 }];
  // Lower-bound / over-limit guardrail, as used by a DENY policy ("deny amount > cap").
  const overLimit = [{ field: '_body.amount', operator: 'gt' as const, value: 50000 }];

  it('Infinity does not satisfy an upper bound (allow condition does not match)', () => {
    expect(evaluateConditions(upperBound, { _body: { amount: Infinity } })).toBe(false);
  });

  it('Infinity satisfies an over-limit check (deny condition matches)', () => {
    expect(evaluateConditions(overLimit, { _body: { amount: Infinity } })).toBe(true);
  });

  it('NaN fails closed on both an upper bound and an over-limit check', () => {
    expect(evaluateConditions(upperBound, { _body: { amount: NaN } })).toBe(false);
    expect(evaluateConditions(overLimit, { _body: { amount: NaN } })).toBe(true);
  });

  it('the string "Infinity" is treated as non-finite, not as an unknown', () => {
    expect(evaluateConditions(upperBound, { _body: { amount: 'Infinity' } })).toBe(false);
    expect(evaluateConditions(overLimit, { _body: { amount: 'Infinity' } })).toBe(true);
  });

  it('-Infinity behaves naturally (within an upper bound, not over a limit)', () => {
    expect(evaluateConditions(upperBound, { _body: { amount: -Infinity } })).toBe(true);
    expect(evaluateConditions(overLimit, { _body: { amount: -Infinity } })).toBe(false);
  });

  it('finite numbers are unchanged', () => {
    expect(evaluateConditions(upperBound, { _body: { amount: 49999 } })).toBe(true);
    expect(evaluateConditions(upperBound, { _body: { amount: 50001 } })).toBe(false);
    expect(evaluateConditions(overLimit, { _body: { amount: 50001 } })).toBe(true);
    expect(evaluateConditions(overLimit, { _body: { amount: 100 } })).toBe(false);
  });

  it('numeric strings are unchanged', () => {
    expect(evaluateConditions(upperBound, { _body: { amount: '49999' } })).toBe(true);
    expect(evaluateConditions(overLimit, { _body: { amount: '60000' } })).toBe(true);
  });

  it('a genuinely non-numeric string does not match either way', () => {
    expect(evaluateConditions(upperBound, { _body: { amount: 'abc' } })).toBe(false);
    expect(evaluateConditions(overLimit, { _body: { amount: 'abc' } })).toBe(false);
  });
});

describe('policyEngine - not_host_in (deny-style negation)', () => {
  const denyWhenNotAllowed = [
    { field: '_body.redirect_url', operator: 'not_host_in' as const, value: ['example.com'] },
  ];

  it('matches (fires) when the host is NOT in the allowlist', () => {
    expect(evaluateConditions(denyWhenNotAllowed, { _body: { redirect_url: 'https://evil.com/x' } })).toBe(true);
  });

  it('does not match when the host is an allowed domain or subdomain', () => {
    expect(evaluateConditions(denyWhenNotAllowed, { _body: { redirect_url: 'https://example.com' } })).toBe(false);
    expect(evaluateConditions(denyWhenNotAllowed, { _body: { redirect_url: 'https://hooks.example.com/cb' } })).toBe(false);
  });

  it('matches a look-alike domain (dot-boundary)', () => {
    expect(evaluateConditions(denyWhenNotAllowed, { _body: { redirect_url: 'https://notexample.com/x' } })).toBe(true);
  });

  it('fails closed (matches) on an unparseable URL', () => {
    expect(evaluateConditions(denyWhenNotAllowed, { _body: { redirect_url: 'not a url' } })).toBe(true);
  });
});

describe('policyEngine - not_domain_in (deny-style negation)', () => {
  const denyWhenNotAllowed = [
    { field: '_body.to', operator: 'not_domain_in' as const, value: ['corp.com'] },
  ];

  it('matches (fires) when the recipient domain is NOT allowed', () => {
    expect(evaluateConditions(denyWhenNotAllowed, { _body: { to: 'attacker@evil.com' } })).toBe(true);
  });

  it('does not match an allowed domain or subdomain', () => {
    expect(evaluateConditions(denyWhenNotAllowed, { _body: { to: 'alice@corp.com' } })).toBe(false);
    expect(evaluateConditions(denyWhenNotAllowed, { _body: { to: 'bob@eng.corp.com' } })).toBe(false);
  });

  it('fails closed (matches) on a value with no "@"', () => {
    expect(evaluateConditions(denyWhenNotAllowed, { _body: { to: 'not-an-email' } })).toBe(true);
  });
});
