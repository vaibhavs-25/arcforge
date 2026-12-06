import { describe, it, expect } from 'vitest';
import { evaluateFactChecks, parseFactRules, type Check } from '../../src/permissions/factRule.js';
import type { FactSet } from '../../src/factsource/factResolver.js';

// Facts helper
function facts(map: Record<string, { kind: 'facts'; facts: Record<string, unknown> } | { kind: 'unknown'; reason?: string }>): FactSet {
  return map as unknown as FactSet;
}

const ctxBase = {
  params: { _body: { amount: 100, order_id: 'ORD-1', tags: ['a', 'b'], when: 5 } },
  context: { caller: { tenant_id: 'tenant-1', role: 'agent' } },
  facts: facts({
    order: { kind: 'facts', facts: { refundable: 500, status: 'open', owner_tenant: 'tenant-1', labels: ['x', 'y'] } },
    customer: { kind: 'facts', facts: { owner_tenant: 'tenant-1' } },
    missing: { kind: 'unknown', reason: 'not found' },
  }),
};

function check(left: Check['left'], op: Check['op'], right: Check['right']): Check {
  return { left, op, right };
}

describe('evaluateFactChecks — operators', () => {
  it('eq / neq', () => {
    expect(evaluateFactChecks([check({ from: 'const', value: 1 }, 'eq', { from: 'const', value: 1 })], ctxBase).kind).toBe('ok');
    expect(evaluateFactChecks([check({ from: 'const', value: 1 }, 'eq', { from: 'const', value: 2 })], ctxBase).kind).toBe('fail');
    expect(evaluateFactChecks([check({ from: 'const', value: 1 }, 'neq', { from: 'const', value: 2 })], ctxBase).kind).toBe('ok');
    expect(evaluateFactChecks([check({ from: 'const', value: 1 }, 'neq', { from: 'const', value: 1 })], ctxBase).kind).toBe('fail');
  });

  it('lt / lte / gt / gte', () => {
    const c = (op: Check['op'], l: number, r: number) =>
      evaluateFactChecks([check({ from: 'const', value: l }, op, { from: 'const', value: r })], ctxBase).kind;
    expect(c('lt', 1, 2)).toBe('ok');
    expect(c('lt', 2, 2)).toBe('fail');
    expect(c('lte', 2, 2)).toBe('ok');
    expect(c('gt', 3, 2)).toBe('ok');
    expect(c('gt', 2, 2)).toBe('fail');
    expect(c('gte', 2, 2)).toBe('ok');
  });

  it('in / not_in (scalar against a list)', () => {
    expect(evaluateFactChecks([check({ from: 'const', value: 'a' }, 'in', { from: 'const', value: ['a', 'b'] })], ctxBase).kind).toBe('ok');
    expect(evaluateFactChecks([check({ from: 'const', value: 'z' }, 'in', { from: 'const', value: ['a', 'b'] })], ctxBase).kind).toBe('fail');
    expect(evaluateFactChecks([check({ from: 'const', value: 'z' }, 'not_in', { from: 'const', value: ['a', 'b'] })], ctxBase).kind).toBe('ok');
    expect(evaluateFactChecks([check({ from: 'const', value: 'a' }, 'not_in', { from: 'const', value: ['a', 'b'] })], ctxBase).kind).toBe('fail');
  });

  it('contains (list against a scalar)', () => {
    expect(evaluateFactChecks([check({ from: 'fact', ref: 'order.labels' }, 'contains', { from: 'const', value: 'x' })], ctxBase).kind).toBe('ok');
    expect(evaluateFactChecks([check({ from: 'fact', ref: 'order.labels' }, 'contains', { from: 'const', value: 'nope' })], ctxBase).kind).toBe('fail');
  });

  it('within (number inside a {min,max} and a [min,max] range)', () => {
    expect(evaluateFactChecks([check({ from: 'const', value: 5 }, 'within', { from: 'const', value: { min: 1, max: 10 } })], ctxBase).kind).toBe('ok');
    expect(evaluateFactChecks([check({ from: 'const', value: 50 }, 'within', { from: 'const', value: { min: 1, max: 10 } })], ctxBase).kind).toBe('fail');
    expect(evaluateFactChecks([check({ from: 'const', value: 5 }, 'within', { from: 'const', value: [1, 10] })], ctxBase).kind).toBe('ok');
  });
});

describe('evaluateFactChecks — operand sources', () => {
  it('request operand', () => {
    expect(evaluateFactChecks([check({ from: 'request', ref: '_body.amount' }, 'eq', { from: 'const', value: 100 })], ctxBase).kind).toBe('ok');
  });

  it('context operand', () => {
    expect(evaluateFactChecks([check({ from: 'context', ref: 'caller.role' }, 'eq', { from: 'const', value: 'agent' })], ctxBase).kind).toBe('ok');
  });

  it('fact operand', () => {
    expect(evaluateFactChecks([check({ from: 'fact', ref: 'order.status' }, 'eq', { from: 'const', value: 'open' })], ctxBase).kind).toBe('ok');
  });

  it('const operand', () => {
    expect(evaluateFactChecks([check({ from: 'const', value: 'x' }, 'eq', { from: 'const', value: 'x' })], ctxBase).kind).toBe('ok');
  });

  it('fact-vs-fact: two lookups sharing the same owner', () => {
    expect(
      evaluateFactChecks([check({ from: 'fact', ref: 'order.owner_tenant' }, 'eq', { from: 'fact', ref: 'customer.owner_tenant' })], ctxBase).kind,
    ).toBe('ok');
  });

  it('fact-vs-context: tenant match (request amount within fact ceiling, tenant equals caller)', () => {
    const checks: Check[] = [
      check({ from: 'request', ref: '_body.amount' }, 'lte', { from: 'fact', ref: 'order.refundable' }),
      check({ from: 'fact', ref: 'order.owner_tenant' }, 'eq', { from: 'context', ref: 'caller.tenant_id' }),
    ];
    expect(evaluateFactChecks(checks, ctxBase).kind).toBe('ok');
  });
});

describe('evaluateFactChecks — fail-closed semantics', () => {
  it('an unknown fact makes the check unverifiable', () => {
    const res = evaluateFactChecks([check({ from: 'fact', ref: 'missing.foo' }, 'eq', { from: 'const', value: 1 })], ctxBase);
    expect(res.kind).toBe('unverifiable');
  });

  it('a missing request operand is unverifiable (not a silent pass)', () => {
    const res = evaluateFactChecks([check({ from: 'request', ref: '_body.absent' }, 'eq', { from: 'const', value: 1 })], ctxBase);
    expect(res.kind).toBe('unverifiable');
  });

  it('a real mismatch on resolved values fails', () => {
    const res = evaluateFactChecks([check({ from: 'request', ref: '_body.amount' }, 'eq', { from: 'const', value: 999 })], ctxBase);
    expect(res.kind).toBe('fail');
  });

  it('a concrete fail outranks an unverifiable check', () => {
    const checks: Check[] = [
      check({ from: 'fact', ref: 'missing.foo' }, 'eq', { from: 'const', value: 1 }), // unverifiable
      check({ from: 'request', ref: '_body.amount' }, 'eq', { from: 'const', value: 999 }), // fail
    ];
    expect(evaluateFactChecks(checks, ctxBase).kind).toBe('fail');
  });

  it('no checks -> ok', () => {
    expect(evaluateFactChecks([], ctxBase).kind).toBe('ok');
  });
});

describe('parseFactRules', () => {
  it('normalizes a single object, an array, and a JSON string; drops rules with no checks', () => {
    const rule = { factLookups: [{ alias: 'order', lookup: 'orders', keyField: '_body.order_id' }], checks: [check({ from: 'const', value: 1 }, 'eq', { from: 'const', value: 1 })] };
    expect(parseFactRules(rule)).toHaveLength(1);
    expect(parseFactRules([rule, rule])).toHaveLength(2);
    expect(parseFactRules(JSON.stringify(rule))).toHaveLength(1);
    expect(parseFactRules({ factLookups: [], checks: [] })).toHaveLength(0);
    expect(parseFactRules(null)).toHaveLength(0);
    expect(parseFactRules('not json')).toHaveLength(0);
    expect(parseFactRules(rule)[0].onUnverifiable).toBe('review'); // default
  });
});
