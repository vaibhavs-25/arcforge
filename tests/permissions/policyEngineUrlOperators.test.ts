import { describe, it, expect } from 'vitest';
import { evaluateConditions } from '../../src/permissions/policyEngine.js';

// Argument-value allowlists for URL and email fields: host_in and domain_in.
// These let a policy allowlist the destination of a URL argument (redirect,
// webhook) or an email recipient by domain, where exact-match `in` cannot,
// because real URLs and addresses vary in path/local-part.

describe('policyEngine - host_in', () => {
  const allow = [{ field: '_body.redirect_url', operator: 'host_in' as const, value: ['example.com'] }];

  it('allows a URL whose host is a subdomain of an allowed domain', () => {
    expect(evaluateConditions(allow, { _body: { redirect_url: 'https://hooks.example.com/callback?x=1' } })).toBe(true);
  });

  it('allows a URL whose host equals the allowed domain exactly', () => {
    expect(evaluateConditions(allow, { _body: { redirect_url: 'https://example.com' } })).toBe(true);
  });

  it('denies a URL on a different domain', () => {
    expect(evaluateConditions(allow, { _body: { redirect_url: 'https://evil-attacker.com/steal' } })).toBe(false);
  });

  it('denies a look-alike domain (subdomain dot-boundary)', () => {
    // notexample.com must NOT match example.com.
    expect(evaluateConditions(allow, { _body: { redirect_url: 'https://notexample.com/x' } })).toBe(false);
  });

  it('denies a non-URL value (fails closed)', () => {
    expect(evaluateConditions(allow, { _body: { redirect_url: 'not a url' } })).toBe(false);
  });

  it('denies when the field is missing (fails closed)', () => {
    expect(evaluateConditions(allow, { _body: {} })).toBe(false);
  });

  it('is case insensitive', () => {
    expect(evaluateConditions(allow, { _body: { redirect_url: 'HTTPS://HOOKS.EXAMPLE.COM/cb' } })).toBe(true);
  });

  it('matches against any domain in the allowlist', () => {
    const multi = [{ field: 'url', operator: 'host_in' as const, value: ['a.com', 'trusted-partner.com'] }];
    expect(evaluateConditions(multi, { url: 'https://api.trusted-partner.com/v1' })).toBe(true);
    expect(evaluateConditions(multi, { url: 'https://api.untrusted.com/v1' })).toBe(false);
  });

  it('fails closed when the allowlist is not an array', () => {
    const bad = [{ field: 'url', operator: 'host_in' as const, value: 'example.com' }];
    expect(evaluateConditions(bad, { url: 'https://example.com' })).toBe(false);
  });
});

describe('policyEngine - domain_in', () => {
  const allow = [{ field: '_body.to', operator: 'domain_in' as const, value: ['ourcompany.com'] }];

  it('allows an address on the allowed domain', () => {
    expect(evaluateConditions(allow, { _body: { to: 'user@ourcompany.com' } })).toBe(true);
  });

  it('allows an address on a subdomain of the allowed domain', () => {
    expect(evaluateConditions(allow, { _body: { to: 'user@mail.ourcompany.com' } })).toBe(true);
  });

  it('denies an address on a different domain', () => {
    expect(evaluateConditions(allow, { _body: { to: 'user@evil.com' } })).toBe(false);
  });

  it('denies a look-alike domain (subdomain dot-boundary)', () => {
    expect(evaluateConditions(allow, { _body: { to: 'user@notourcompany.com' } })).toBe(false);
  });

  it('denies a value with no @ (fails closed)', () => {
    expect(evaluateConditions(allow, { _body: { to: 'not-an-email' } })).toBe(false);
  });

  it('is case insensitive', () => {
    expect(evaluateConditions(allow, { _body: { to: 'User@MAIL.OurCompany.com' } })).toBe(true);
  });
});

describe('policyEngine - existing operators still behave', () => {
  it('eq, in, lte unchanged', () => {
    expect(evaluateConditions([{ field: 'amount', operator: 'eq', value: 100 }], { amount: 100 })).toBe(true);
    expect(evaluateConditions([{ field: 'status', operator: 'in', value: ['active'] }], { status: 'active' })).toBe(true);
    expect(evaluateConditions([{ field: 'status', operator: 'in', value: ['active'] }], { status: 'failed' })).toBe(false);
    expect(evaluateConditions([{ field: 'amount', operator: 'lte', value: 500 }], { amount: '500' })).toBe(true);
  });
});
