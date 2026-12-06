// ---------------------------------------------------------------------------
// FactRule — the per-capability config for server-held-fact verification, plus
// a PURE evaluator (no I/O) that compares a request against resolved facts.
//
// A FactRule declares WHICH facts to resolve (factLookups) and a set of binary
// checks over four operand sources: the normalized request, the caller/auth
// context, the resolved facts, and constants. The evaluator returns one of:
//   - ok:           every check resolved and held.
//   - fail:         a check resolved on both sides and did NOT hold -> DENY.
//   - unverifiable: a check could not be resolved (an unknown fact, or a missing
//                   request/context operand) -> fail closed ("unknown is not
//                   match"). The stage maps this to Review or Deny.
//
// Precedence: a concrete FAIL outranks an UNVERIFIABLE, so an agent cannot hide
// a real mismatch behind an unresolvable operand. The evaluator never returns
// ok on the strength of an unresolved operand.
// ---------------------------------------------------------------------------

import type { FactLookup } from '../factsource/factSource.js';
import type { FactSet } from '../factsource/factResolver.js';

export type { FactLookup } from '../factsource/factSource.js';

/** The operators a Check may use. */
export type CheckOp =
  | 'eq'
  | 'neq'
  | 'lt'
  | 'lte'
  | 'gt'
  | 'gte'
  | 'in'
  | 'not_in'
  | 'contains'
  | 'within';

/**
 * An operand resolves to a value from one of four sources:
 *   - request: a dot-path into the normalized request params (`ref`).
 *   - context: a caller/auth attribute, e.g. "caller.tenant_id" (`ref`).
 *   - fact:    "alias.fieldName" into the resolved facts (`ref`).
 *   - const:   a literal `value`.
 */
export interface Operand {
  from: 'request' | 'context' | 'fact' | 'const';
  /** Path/reference for request, context, and fact operands. */
  ref?: string;
  /** Literal value for a const operand. */
  value?: unknown;
}

export interface Check {
  left: Operand;
  op: CheckOp;
  right: Operand;
}

export interface FactRule {
  /** Facts to resolve before evaluating the checks. */
  factLookups: FactLookup[];
  /** The checks; ALL must hold (AND semantics). */
  checks: Check[];
  /**
   * What an unverifiable check means. "review" routes to the non-executing
   * approval tier (default); "deny" rejects outright.
   */
  onUnverifiable?: 'review' | 'deny';
}

/** The outcome of evaluating a rule's checks. */
export type CheckEvalResult =
  | { kind: 'ok' }
  | { kind: 'fail'; reason: string }
  | { kind: 'unverifiable'; reason: string };

export interface EvalContext {
  params: Record<string, unknown>;
  context: Record<string, unknown>;
  facts: FactSet;
}

// ---------------------------------------------------------------------------
// Operand resolution
// ---------------------------------------------------------------------------

type Resolved =
  | { ok: true; value: unknown }
  | { ok: false; unverifiable: true; reason: string };

function resolveOperand(operand: Operand, ctx: EvalContext): Resolved {
  switch (operand.from) {
    case 'const':
      return { ok: true, value: operand.value };

    case 'request': {
      const v = getPath(ctx.params, operand.ref ?? '');
      if (v === undefined) {
        return { ok: false, unverifiable: true, reason: `request field '${operand.ref}' is not present` };
      }
      return { ok: true, value: v };
    }

    case 'context': {
      const v = getPath(ctx.context, operand.ref ?? '');
      if (v === undefined) {
        return { ok: false, unverifiable: true, reason: `context attribute '${operand.ref}' is not present` };
      }
      return { ok: true, value: v };
    }

    case 'fact': {
      const ref = operand.ref ?? '';
      const dot = ref.indexOf('.');
      if (dot < 0) {
        return { ok: false, unverifiable: true, reason: `fact ref '${ref}' must be 'alias.field'` };
      }
      const alias = ref.slice(0, dot);
      const field = ref.slice(dot + 1);
      const result = ctx.facts[alias];
      if (!result || result.kind === 'unknown') {
        // The fact could not be resolved at all -> unknown is NOT a match.
        return {
          ok: false,
          unverifiable: true,
          reason: `fact '${alias}' is unknown${result?.kind === 'unknown' && result.reason ? ` (${result.reason})` : ''}`,
        };
      }
      const value = getPath(result.facts as Record<string, unknown>, field);
      if (value === undefined) {
        // The resource was resolved but does not carry this attribute.
        return { ok: false, unverifiable: true, reason: `fact '${alias}' has no field '${field}'` };
      }
      return { ok: true, value };
    }

    default:
      return { ok: false, unverifiable: true, reason: `unknown operand source` };
  }
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

/**
 * Evaluate every check (AND). A concrete FAIL outranks an UNVERIFIABLE, which
 * outranks OK. The result never passes on the strength of an unresolved operand.
 */
export function evaluateFactChecks(checks: Check[], ctx: EvalContext): CheckEvalResult {
  if (!Array.isArray(checks) || checks.length === 0) return { kind: 'ok' };

  let firstUnverifiable: string | null = null;

  for (const check of checks) {
    const left = resolveOperand(check.left, ctx);
    const right = resolveOperand(check.right, ctx);

    if (!left.ok || !right.ok) {
      const reason = !left.ok ? left.reason : (right as { reason: string }).reason;
      if (firstUnverifiable === null) firstUnverifiable = reason;
      continue; // keep scanning — a concrete fail later still wins.
    }

    const outcome = applyOp(check.op, left.value, right.value);
    if (!outcome.pass) {
      return { kind: 'fail', reason: outcome.reason };
    }
  }

  if (firstUnverifiable !== null) {
    return { kind: 'unverifiable', reason: firstUnverifiable };
  }
  return { kind: 'ok' };
}

interface OpOutcome {
  pass: boolean;
  reason: string;
}

function applyOp(op: CheckOp, left: unknown, right: unknown): OpOutcome {
  const desc = `${stringify(left)} ${op} ${stringify(right)}`;
  const fail = (): OpOutcome => ({ pass: false, reason: `fact check failed: ${desc}` });
  const pass = (): OpOutcome => ({ pass: true, reason: `fact check held: ${desc}` });

  switch (op) {
    case 'eq':
      return looseEqual(left, right) ? pass() : fail();
    case 'neq':
      return !looseEqual(left, right) ? pass() : fail();

    case 'lt':
    case 'lte':
    case 'gt':
    case 'gte': {
      const a = toNumber(left);
      const b = toNumber(right);
      if (a === null || b === null) return fail(); // present but not comparable -> fail closed.
      const held =
        op === 'lt' ? a < b : op === 'lte' ? a <= b : op === 'gt' ? a > b : a >= b;
      return held ? pass() : fail();
    }

    case 'in': {
      // scalar `left` is a member of list `right`.
      if (!Array.isArray(right)) return fail();
      return right.some((x) => looseEqual(left, x)) ? pass() : fail();
    }
    case 'not_in': {
      if (!Array.isArray(right)) return fail();
      return right.some((x) => looseEqual(left, x)) ? fail() : pass();
    }
    case 'contains': {
      // list `left` contains scalar `right`.
      if (!Array.isArray(left)) return fail();
      return left.some((x) => looseEqual(x, right)) ? pass() : fail();
    }

    case 'within': {
      // number/time `left` within a {min,max} object or [min,max] range `right`.
      const a = toNumber(left);
      if (a === null) return fail();
      const range = toRange(right);
      if (!range) return fail();
      const okMin = range.min === undefined || a >= range.min;
      const okMax = range.max === undefined || a <= range.max;
      return okMin && okMax ? pass() : fail();
    }

    default:
      return fail();
  }
}

// ---------------------------------------------------------------------------
// Parsing a raw (jsonb) config into FactRule[]
// ---------------------------------------------------------------------------

/**
 * Normalize a capability's raw `fact_rules` (object, array, or JSON string)
 * into a FactRule[]. A rule missing checks/lookups is dropped. Returns [] for
 * anything unusable, so a capability with no (or malformed) rules simply skips
 * the stage.
 */
export function parseFactRules(raw: unknown): FactRule[] {
  if (raw === null || raw === undefined) return [];
  let value: unknown = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  const list = Array.isArray(value) ? value : [value];
  const rules: FactRule[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const checks = Array.isArray(r['checks']) ? (r['checks'] as Check[]) : [];
    const factLookups = Array.isArray(r['factLookups']) ? (r['factLookups'] as FactLookup[]) : [];
    if (checks.length === 0) continue; // a rule with no checks cannot restrict anything.
    const onUnverifiable = r['onUnverifiable'] === 'deny' ? 'deny' : 'review';
    rules.push({ factLookups, checks, onUnverifiable });
  }
  return rules;
}

// ---------------------------------------------------------------------------
// Helpers (pure, generic)
// ---------------------------------------------------------------------------

function getPath(obj: Record<string, unknown>, path: string): unknown {
  if (!path) return undefined;
  let current: unknown = obj;
  for (const part of path.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const t = value.trim();
    if (t === '') return null;
    const n = Number(t);
    if (Number.isFinite(n)) return n;
    // Allow date/time strings for `within` and ordering over timestamps.
    const d = Date.parse(t);
    return Number.isNaN(d) ? null : d;
  }
  return null;
}

function toRange(v: unknown): { min?: number; max?: number } | null {
  if (Array.isArray(v)) {
    if (v.length !== 2) return null;
    const min = toNumber(v[0]);
    const max = toNumber(v[1]);
    if (min === null || max === null) return null;
    return { min, max };
  }
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const range: { min?: number; max?: number } = {};
    if (o['min'] !== undefined) {
      const min = toNumber(o['min']);
      if (min === null) return null;
      range.min = min;
    }
    if (o['max'] !== undefined) {
      const max = toNumber(o['max']);
      if (max === null) return null;
      range.max = max;
    }
    if (range.min === undefined && range.max === undefined) return null;
    return range;
  }
  return null;
}

/** Equality that tolerates scalar/number-string drift and compares arrays element-wise. */
function looseEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  const scalar = (x: unknown): x is string | number | boolean =>
    typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean';
  if (scalar(a) && scalar(b)) return String(a) === String(b);
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => looseEqual(x, b[i]));
  }
  return false;
}

function stringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stringify).join(',')}]`;
  if (v && typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
