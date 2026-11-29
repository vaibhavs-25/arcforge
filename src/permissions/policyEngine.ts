// ---------------------------------------------------------------------------
// Permission Engine — Policy Evaluation Engine
// Implements RBAC (role/agent-based) + ABAC (attribute/condition-based) evaluation.
//
// Decision priority:
//   1. DENY with matching conditions → DENY (deny takes precedence)
//   2. ALLOW with requires_approval=true → APPROVAL_REQUIRED
//   3. ALLOW with matching conditions → ALLOW
//   4. No matching policy → NO_POLICY (caller decides default)
// ---------------------------------------------------------------------------

import type postgres from 'postgres';
import { PolicyDecision, PermissionEngineConstants } from '../common/constants.js';
import { getApplicablePolicies } from './policyRepository.js';
import type { PolicyCondition, PolicyRow } from './policyRepository.js';
import type { VelocityLimit } from '../common/velocity.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PolicyEvaluationResult {
  /** The access decision */
  decision: string; // PolicyDecision value
  /** The policy that produced this decision, if any */
  matchedPolicyId: string | null;
  /** Human-readable reason for the decision */
  reason: string;
  /** Set to true when the decision is APPROVAL_REQUIRED */
  requiresApproval: boolean;
  /** Rolling-window budget to enforce on this allowed call, if the policy defines one. */
  velocity?: VelocityLimit | null;
}

export interface EvaluationContext {
  /** Organization that owns the capability */
  organizationId: string;
  /** Agent identifier making the request */
  agentId: string;
  /** Name of the capability being invoked */
  capabilityName: string;
  /** Invocation parameters (used for ABAC condition evaluation) */
  parameters: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Policy evaluation
// ---------------------------------------------------------------------------

/**
 * Evaluate applicable policies for a given agent + capability invocation.
 *
 * Algorithm:
 *  1. Fetch all policies for (organizationId, agentId) — includes org-wide policies.
 *  2. Filter to policies whose capability_pattern matches the capability name.
 *  3. Evaluate ABAC conditions for each matching policy.
 *  4. Apply priority: DENY > APPROVAL_REQUIRED > ALLOW > NO_POLICY.
 */
export async function evaluatePolicy(
  sql: postgres.Sql,
  context: EvaluationContext,
): Promise<PolicyEvaluationResult> {
  const policies = await getApplicablePolicies(
    sql,
    context.organizationId,
    context.agentId,
  );

  // Guard against extremely large policy sets
  const evaluated = policies.slice(0, PermissionEngineConstants.MAX_POLICIES_EVALUATED);

  const matchedDeny: PolicyRow[] = [];
  const matchedAllowApproval: PolicyRow[] = [];
  const matchedAllow: PolicyRow[] = [];

  for (const policy of evaluated) {
    if (!matchesCapabilityPattern(policy.capability_pattern, context.capabilityName)) {
      continue;
    }
    if (!evaluateConditions(policy.conditions, context.parameters)) {
      continue;
    }

    if (policy.effect === 'deny') {
      matchedDeny.push(policy);
    } else if (policy.requires_approval) {
      matchedAllowApproval.push(policy);
    } else {
      matchedAllow.push(policy);
    }
  }

  // DENY takes absolute precedence
  if (matchedDeny.length > 0) {
    const p = matchedDeny[0];
    return {
      decision: PolicyDecision.DENY,
      matchedPolicyId: p.id,
      reason: p.description ?? `Policy '${p.id}' denies access to '${context.capabilityName}'`,
      requiresApproval: false,
    };
  }

  // Approval required
  if (matchedAllowApproval.length > 0) {
    const p = matchedAllowApproval[0];
    return {
      decision: PolicyDecision.APPROVAL_REQUIRED,
      matchedPolicyId: p.id,
      reason: p.description ?? `Action requires human approval (policy '${p.id}')`,
      requiresApproval: true,
    };
  }

  // Explicit allow
  if (matchedAllow.length > 0) {
    const p = matchedAllow[0];
    // Carry a velocity budget from the first matched allow policy that has one,
    // so the handler can enforce cumulative spend/count on top of the allow.
    const withVelocity = matchedAllow.find((m) => m.velocity);
    return {
      decision: PolicyDecision.ALLOW,
      matchedPolicyId: p.id,
      reason: p.description ?? `Policy '${p.id}' allows access to '${context.capabilityName}'`,
      requiresApproval: false,
      velocity: withVelocity?.velocity ?? null,
    };
  }

  // No matching policy — default to NO_POLICY (caller decides)
  return {
    decision: PolicyDecision.NO_POLICY,
    matchedPolicyId: null,
    reason: `No policy found for agent '${context.agentId}' on capability '${context.capabilityName}'`,
    requiresApproval: false,
  };
}

// ---------------------------------------------------------------------------
// Pattern matching
// ---------------------------------------------------------------------------

/**
 * Match a capability name against a glob-style pattern.
 * Supported wildcards: * (any substring), ? (single character).
 *
 * Examples:
 *   "refund_*"  matches "refund_payment", "refund_order"
 *   "*"         matches everything
 *   "get_user"  matches exactly "get_user"
 */
export function matchesCapabilityPattern(pattern: string, capabilityName: string): boolean {
  if (pattern === '*') return true;
  if (pattern === capabilityName) return true;

  // Convert glob to regex
  const regexStr = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&') // Escape regex special chars
    .replace(/\*/g, '.*')                   // * → .*
    .replace(/\?/g, '.');                   // ? → .

  try {
    return new RegExp(`^${regexStr}$`).test(capabilityName);
  } catch {
    // Fallback to exact match if regex is invalid
    return pattern === capabilityName;
  }
}

// ---------------------------------------------------------------------------
// ABAC condition evaluation
// ---------------------------------------------------------------------------

/**
 * Evaluate all ABAC conditions against the invocation parameters.
 * All conditions must pass (AND semantics).
 * Returns true if conditions array is empty (unconditional policy).
 */
export function evaluateConditions(
  conditions: PolicyCondition[] | string,
  parameters: Record<string, unknown>,
): boolean {
  const parsedConditions = typeof conditions === 'string'
    ? JSON.parse(conditions) as PolicyCondition[]
    : conditions;

  if (!Array.isArray(parsedConditions) || parsedConditions.length === 0) return true;

  // Evaluate at most MAX_CONDITIONS_PER_POLICY conditions
  const toEvaluate = parsedConditions.slice(0, PermissionEngineConstants.MAX_CONDITIONS_PER_POLICY);

  return toEvaluate.every((condition) => evaluateSingleCondition(condition, parameters));
}

/**
 * Evaluate a single ABAC condition.
 * Supports dot-notation field paths (e.g. "order.amount").
 */
function evaluateSingleCondition(
  condition: PolicyCondition,
  parameters: Record<string, unknown>,
): boolean {
  const actualValue = getNestedValue(parameters, condition.field);
  const conditionValue = condition.value;

  switch (condition.operator) {
    case 'eq':
      return actualValue === conditionValue;
    case 'neq':
      return actualValue !== conditionValue;
    case 'lt':
    case 'lte':
    case 'gt':
    case 'gte':
      return compareOrdering(condition.operator, actualValue, conditionValue);
    case 'in':
      return Array.isArray(conditionValue) && conditionValue.includes(actualValue);
    case 'not_in':
      return Array.isArray(conditionValue) && !conditionValue.includes(actualValue);
    case 'host_in':
      return hostAllowed(actualValue, conditionValue);
    case 'not_host_in':
      // Deny-style negation: true when the URL host is NOT in the allowlist. An
      // unparseable URL or a malformed allowlist counts as not-allowed, so a deny
      // policy using this operator fires (fail closed).
      return !hostAllowed(actualValue, conditionValue);
    case 'domain_in':
      return domainAllowed(actualValue, conditionValue);
    case 'not_domain_in':
      // Deny-style negation of domain_in, with the same fail-closed behavior.
      return !domainAllowed(actualValue, conditionValue);
    default:
      return false;
  }
}

/**
 * Coerce a value for ordering comparisons, preserving non-finite numerics so a
 * numeric guardrail cannot be bypassed by Infinity/-Infinity/NaN. Returns a
 * finite number, +/-Infinity, or NaN for a numeric-looking value, and null only
 * for a genuinely non-numeric value (e.g. "abc", an object, a boolean), which
 * keeps the prior behavior for those.
 */
function toComparable(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const t = value.trim();
    if (t === '') return null;
    if (/^-?infinity$/i.test(t)) return t.startsWith('-') ? -Infinity : Infinity;
    if (/^nan$/i.test(t)) return NaN;
    const n = Number(t);
    return Number.isNaN(n) ? null : n; // a non-numeric string stays null (unchanged)
  }
  return null;
}

/**
 * Ordering comparison (lt/lte/gt/gte) that fails closed on a non-finite actual
 * value. The threshold must be a finite authored number. A NaN actual cannot be
 * proven within an upper bound (lt/lte -> false) and is treated as over a lower
 * bound (gt/gte -> true), so neither an allow upper-bound nor a deny lower-bound
 * can be slipped past with a non-finite value. Infinity and -Infinity compare
 * naturally (Infinity > n, Infinity not <= n, -Infinity <= n, etc.).
 */
function compareOrdering(op: string, actualValue: unknown, conditionValue: unknown): boolean {
  const a = toComparable(actualValue);
  const b = asNumber(conditionValue); // threshold must be a finite number
  if (a === null || b === null) return false;
  if (Number.isNaN(a)) return op === 'gt' || op === 'gte';
  switch (op) {
    case 'lt': return a < b;
    case 'lte': return a <= b;
    case 'gt': return a > b;
    case 'gte': return a >= b;
    default: return false;
  }
}

/**
 * True when a URL argument's host equals, or is a subdomain of, one of the
 * allowed domains. The leading dot in the suffix check lets hooks.example.com
 * match example.com while rejecting notexample.com. Fails closed (false) when
 * the value is not a parseable URL or the allowlist is not an array.
 */
function hostAllowed(actualValue: unknown, conditionValue: unknown): boolean {
  if (!Array.isArray(conditionValue)) return false;
  let host: string;
  try {
    host = new URL(String(actualValue)).hostname.toLowerCase();
  } catch {
    return false;
  }
  return conditionValue.some((d) => {
    const dom = String(d).toLowerCase();
    return host === dom || host.endsWith('.' + dom);
  });
}

/**
 * True when an email argument's domain equals, or is a subdomain of, one of the
 * allowed domains, with the same dot-boundary rule as hostAllowed. Fails closed
 * when the value has no '@' or the allowlist is not an array.
 */
function domainAllowed(actualValue: unknown, conditionValue: unknown): boolean {
  if (!Array.isArray(conditionValue)) return false;
  const raw = String(actualValue);
  const at = raw.lastIndexOf('@');
  if (at < 0) return false;
  const domain = raw.slice(at + 1).toLowerCase();
  if (domain === '') return false;
  return conditionValue.some((d) => {
    const dom = String(d).toLowerCase();
    return domain === dom || domain.endsWith('.' + dom);
  });
}

/**
 * Coerce a value to a finite number for ABAC ordering comparisons (lt/lte/gt/gte).
 *
 * Invocation parameters that arrive via query strings or path segments are
 * strings ("600"), while policy thresholds are typically authored as numbers
 * (500). Without coercion a guardrail like `amount > 500` would silently never
 * match a string "600", so the deny/approval policy would fail to fire. This
 * makes the comparison numeric on both sides.
 *
 * Returns null when the value cannot be interpreted as a finite number, in
 * which case the comparison evaluates to false (condition does not match).
 */
function asNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Resolve a dot-notation field path within an object.
 * e.g. getNestedValue({order: {amount: 500}}, "order.amount") → 500
 */
function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}
