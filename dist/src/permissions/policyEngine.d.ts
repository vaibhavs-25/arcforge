import type postgres from 'postgres';
import type { PolicyCondition } from './policyRepository.js';
export interface PolicyEvaluationResult {
    /** The access decision */
    decision: string;
    /** The policy that produced this decision, if any */
    matchedPolicyId: string | null;
    /** Human-readable reason for the decision */
    reason: string;
    /** Set to true when the decision is APPROVAL_REQUIRED */
    requiresApproval: boolean;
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
/**
 * Evaluate applicable policies for a given agent + capability invocation.
 *
 * Algorithm:
 *  1. Fetch all policies for (organizationId, agentId) — includes org-wide policies.
 *  2. Filter to policies whose capability_pattern matches the capability name.
 *  3. Evaluate ABAC conditions for each matching policy.
 *  4. Apply priority: DENY > APPROVAL_REQUIRED > ALLOW > NO_POLICY.
 */
export declare function evaluatePolicy(sql: postgres.Sql, context: EvaluationContext): Promise<PolicyEvaluationResult>;
/**
 * Match a capability name against a glob-style pattern.
 * Supported wildcards: * (any substring), ? (single character).
 *
 * Examples:
 *   "refund_*"  matches "refund_payment", "refund_order"
 *   "*"         matches everything
 *   "get_user"  matches exactly "get_user"
 */
export declare function matchesCapabilityPattern(pattern: string, capabilityName: string): boolean;
/**
 * Evaluate all ABAC conditions against the invocation parameters.
 * All conditions must pass (AND semantics).
 * Returns true if conditions array is empty (unconditional policy).
 */
export declare function evaluateConditions(conditions: PolicyCondition[] | string, parameters: Record<string, unknown>): boolean;
//# sourceMappingURL=policyEngine.d.ts.map