// ---------------------------------------------------------------------------
// Bounded action claims (v2) — a typed, OPT-IN declaration of what the agent
// says it is about to do, verified server-side against the actual request.
//
// The gap this closes (RESEARCH.md §Explanation-Bound Tool Execution): an agent
// can narrate a benign intent ("charge $20 to the customer") while the actual
// request does something larger or different. A claim is the agent's declared
// ceiling/shape; the proxy verifies the real, normalized request against it and
// only ever ADDS restriction — a claim never grants access.
//
// Two rules define the posture:
//   1. "unknown is not match" (FAIL CLOSED): if a field the claim constrains
//      cannot even be resolved from the request, we do NOT silently pass. A
//      present value that violates the claim is a hard DENY (CLAIM_EXCEEDED); a
//      field that cannot be resolved at all is UNVERIFIABLE and routes to the
//      non-executing Review tier (APPROVAL_REQUIRED).
//   2. The claim digest is bound into approvals exactly like the artifact hash
//      (see computeClaimDigest + approvalRepository), so an approval granted for
//      one declared intent cannot be replayed for a different one.
//
// v1 compatibility: the original claim fields (maxAmount, amountField,
// destination, destinationField) keep working unchanged. maxAmount is treated
// as sugar for a bound carrying only a `max` on the amount field.
// ---------------------------------------------------------------------------

import Ajv from 'ajv';
import { createHash } from 'node:crypto';
import { canonicalize } from './artifactHash.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A numeric range constraint on a resolved request field. */
export interface ClaimBound {
  min?: number;
  max?: number;
}

/**
 * The typed action claim. Every field is optional. v1 fields (maxAmount,
 * amountField, destination, destinationField) are preserved verbatim.
 */
export interface ActionClaim {
  /** v2: the declared action name (declarative; bound into the digest). */
  operation?: string;
  /** v2: expected values at request field paths, e.g. { "_body.order_id": "ORD-789" }. */
  resourceIds?: Record<string, string | number | boolean>;
  /** v2: numeric ranges at request field paths, e.g. { "_body.amount": { max: 5000 } }. */
  bounds?: Record<string, ClaimBound>;
  /** v2: declared risk tier (declarative; bound into the digest). */
  riskTier?: 'low' | 'medium' | 'high';
  /** v1: exact value the actual destination must equal. */
  destination?: string | number | boolean;
  /** v1: dot-path to the destination (default "_body.destination"). */
  destinationField?: string;
  /** v1: upper bound the actual amount must not exceed (sugar for a max bound). */
  maxAmount?: number | string;
  /** v1: dot-path to the amount (default "_body.amount"). */
  amountField?: string;
}

/**
 * The outcome of checking a claim against the actual request.
 *  - ok:           every constrained field resolved and satisfied the claim.
 *  - violation:    a constrained field is present and breaks the claim -> DENY.
 *  - unverifiable: a constrained field cannot be resolved at all -> REVIEW.
 */
export type ClaimVerdict =
  | { kind: 'ok' }
  | { kind: 'violation'; reason: string }
  | { kind: 'unverifiable'; reason: string };

// ---------------------------------------------------------------------------
// Shape validation (AJV) — a malformed claim is a 400.
// ---------------------------------------------------------------------------

const claimSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    operation: { type: 'string' },
    resourceIds: {
      type: 'object',
      additionalProperties: { type: ['string', 'number', 'boolean'] },
    },
    bounds: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        additionalProperties: false,
        properties: {
          min: { type: 'number' },
          max: { type: 'number' },
        },
      },
    },
    riskTier: { type: 'string', enum: ['low', 'medium', 'high'] },
    destination: { type: ['string', 'number', 'boolean'] },
    destinationField: { type: 'string' },
    // maxAmount accepts a string too, matching v1 which coerced it via toNumber.
    maxAmount: { type: ['number', 'string'] },
    amountField: { type: 'string' },
  },
} as const;

const ajv = new Ajv({ allErrors: true, strict: false });
const validateClaimSchema = ajv.compile(claimSchema);

/**
 * Validate the shape of a caller-supplied claim. Returns the field-level errors
 * (empty when valid). A non-object (or array) is rejected outright.
 */
export function validateClaim(raw: unknown): { valid: boolean; errors: Array<{ field: string; message: string }> } {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: [{ field: 'claim', message: 'claim must be an object' }] };
  }
  const valid = validateClaimSchema(raw) as boolean;
  if (valid) return { valid: true, errors: [] };
  const errors = (validateClaimSchema.errors ?? []).map((e) => ({
    field: e.instancePath || 'claim',
    message: e.message ?? 'invalid claim field',
  }));
  return { valid: false, errors };
}

// ---------------------------------------------------------------------------
// Claim digest — canonical SHA-256 of the claim, bound into approvals exactly
// like the artifact hash (reuses the same canonicalize()).
// ---------------------------------------------------------------------------

/**
 * Compute a stable, deterministic SHA-256 digest of the claim. Object keys are
 * sorted (via canonicalize), so two semantically-identical claims — regardless
 * of key order — always produce the same digest. This digest is the agent's
 * declared intent; an approval binds to it so a human cannot be tricked into
 * approving one claim and having a different claim executed.
 */
export function computeClaimDigest(claim: ActionClaim): string {
  return createHash('sha256').update(canonicalize(claim)).digest('hex');
}

// ---------------------------------------------------------------------------
// Verification against the actual (normalized) request
// ---------------------------------------------------------------------------

/**
 * Verify a claim against the normalized request parameters. The claim only ever
 * adds restriction: a present-and-violating field is a DENY; a field that cannot
 * be resolved at all is UNVERIFIABLE (routes to Review — "unknown is not match").
 * A present-but-non-finite value where a number is required is a DENY, not
 * unverifiable, because the field IS present — it just fails the bound.
 *
 * Precedence: a concrete violation outranks an unverifiable field (deny wins),
 * so an agent cannot hide a real violation behind an unresolvable field.
 *
 * `operation` and `riskTier` are declarative: they are bound into the digest but
 * not resolved against a request field here.
 * TODO (item 5, deferred): verify `operation`, `riskTier`, and resourceIds
 * against external server-held facts / tenant ownership (payload <= claim <=
 * server intent), rather than only the self-consistency of the request.
 */
export function evaluateClaim(claim: ActionClaim, params: Record<string, unknown>): ClaimVerdict {
  const violations: string[] = [];
  const unverifiable: string[] = [];

  // --- Numeric bounds (v2) + maxAmount (v1 sugar: a bound with only `max`) ---
  const boundsMap: Record<string, ClaimBound> = { ...(claim.bounds ?? {}) };
  if (claim.maxAmount !== undefined && claim.maxAmount !== null) {
    const max = toNumber(claim.maxAmount);
    if (max === null) {
      // A non-finite declared ceiling is itself invalid; fail closed (v1 parity).
      violations.push('Invalid action claim: maxAmount is not a finite number.');
    } else {
      const amountField = typeof claim.amountField === 'string' ? claim.amountField : '_body.amount';
      const existing = boundsMap[amountField] ?? {};
      // If a bound AND maxAmount both target the field, keep the stricter max.
      boundsMap[amountField] = {
        ...existing,
        max: existing.max !== undefined ? Math.min(existing.max, max) : max,
      };
    }
  }

  for (const [field, range] of Object.entries(boundsMap)) {
    const raw = getPath(params, field);
    if (raw === undefined) {
      // Cannot resolve the field at all -> unknown is NOT a match.
      unverifiable.push(`claimed bound field '${field}' is not present in the request; cannot verify (unknown is not match).`);
      continue;
    }
    const actual = toNumber(raw);
    if (actual === null) {
      // Present but not a finite number where a numeric bound is required.
      violations.push(`Action exceeds the declared claim: ${field}=${String(raw)} is not a finite number where a numeric bound is required.`);
      continue;
    }
    if (range.min !== undefined && actual < range.min) {
      violations.push(`Action exceeds the declared claim: ${field}=${actual} is below the declared minimum ${range.min}.`);
    }
    if (range.max !== undefined && actual > range.max) {
      violations.push(`Action exceeds the declared claim: ${field}=${actual} is above the declared maximum ${range.max}.`);
    }
  }

  // --- Resource IDs (v2): exact expected value at each field path ---
  for (const [field, expected] of Object.entries(claim.resourceIds ?? {})) {
    const raw = getPath(params, field);
    if (raw === undefined) {
      unverifiable.push(`claimed resourceId field '${field}' is not present in the request; cannot verify (unknown is not match).`);
      continue;
    }
    if (!valuesEqual(raw, expected)) {
      violations.push(`Action resourceId '${field}'='${String(raw)}' does not match the declared claim value '${String(expected)}'.`);
    }
  }

  // --- Destination (v1): exact match ---
  if (claim.destination !== undefined && claim.destination !== null) {
    const field = typeof claim.destinationField === 'string' ? claim.destinationField : '_body.destination';
    const raw = getPath(params, field);
    if (raw === undefined) {
      unverifiable.push(`claimed destination field '${field}' is not present in the request; cannot verify (unknown is not match).`);
    } else if (raw !== claim.destination) {
      violations.push(`Action destination '${String(raw)}' does not match the declared claim destination '${String(claim.destination)}'.`);
    }
  }

  // Deny outranks review: a present violation is decisive.
  if (violations.length > 0) return { kind: 'violation', reason: violations[0] };
  if (unverifiable.length > 0) return { kind: 'unverifiable', reason: unverifiable[0] };
  return { kind: 'ok' };
}

// ---------------------------------------------------------------------------
// Helpers (local copies; pure and generic)
// ---------------------------------------------------------------------------

/** Resolve a dot-path (e.g. "_body.amount") within an object; undefined if absent. */
function getPath(obj: Record<string, unknown>, path: string): unknown {
  let current: unknown = obj;
  for (const part of path.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/** Coerce a value to a finite number, or null. */
function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Equality for resourceId comparison. Strict first, then a string-coerced
 * compare so a numeric id ("789" vs 789) does not read as a mismatch after the
 * request normalizer coerces numeric-looking strings.
 */
function valuesEqual(actual: unknown, expected: unknown): boolean {
  if (actual === expected) return true;
  if (
    (typeof actual === 'string' || typeof actual === 'number' || typeof actual === 'boolean') &&
    (typeof expected === 'string' || typeof expected === 'number' || typeof expected === 'boolean')
  ) {
    return String(actual) === String(expected);
  }
  return false;
}
