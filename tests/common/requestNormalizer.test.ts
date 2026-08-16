import { describe, it, expect } from 'vitest';
import { normalizeParameters } from '../../src/common/requestNormalizer.js';

describe('normalizeParameters', () => {
  it('coerces numeric strings to numbers (so numeric guardrails cannot be evaded)', () => {
    const out = normalizeParameters({ _body: { amount: '9999', currency: 'usd' } });
    expect(out).toEqual({ _body: { amount: 9999, currency: 'usd' } });
  });

  it('trims whitespace, including around numbers', () => {
    const out = normalizeParameters({ _body: { amount: '  600 ', note: '  hi ' } });
    expect(out).toEqual({ _body: { amount: 600, note: 'hi' } });
  });

  it('drops null and undefined values', () => {
    const out = normalizeParameters({ a: null, b: undefined, c: 1 });
    expect(out).toEqual({ c: 1 });
  });

  it('does not mutate the input', () => {
    const input = { _body: { amount: '50' } };
    normalizeParameters(input);
    expect(input).toEqual({ _body: { amount: '50' } });
  });

  it('leaves genuine strings alone', () => {
    const out = normalizeParameters({ _body: { currency: 'usd', id: 'cus_123' } });
    expect(out).toEqual({ _body: { currency: 'usd', id: 'cus_123' } });
  });
});
