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
    case 'lt': {
      const a = asNumber(actualValue), b = asNumber(conditionValue);
      return a !== null && b !== null ? a < b : false;
    }
    case 'lte': {
      const a = asNumber(actualValue), b = asNumber(conditionValue);
      return a !== null && b !== null ? a <= b : false;
    }
    case 'gt': {
      const a = asNumber(actualValue), b = asNumber(conditionValue);
      return a !== null && b !== null ? a > b : false;
    }
    case 'gte': {
      const a = asNumber(actualValue), b = asNumber(conditionValue);
      return a !== null && b !== null ? a >= b : false;
    }
    case 'in':
      return Array.isArray(conditionValue) && conditionValue.includes(actualValue);
    case 'not_in':
      return Array.isArray(conditionValue) && !conditionValue.includes(actualValue);
    default:
      return false;
  }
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
