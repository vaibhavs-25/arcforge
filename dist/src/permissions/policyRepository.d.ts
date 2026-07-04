import type postgres from 'postgres';
export interface PolicyRow {
    id: string;
    organization_id: string;
    agent_id: string | null;
    capability_pattern: string;
    effect: 'allow' | 'deny';
    conditions: PolicyCondition[];
    requires_approval: boolean;
    description: string | null;
    created_at: Date;
    updated_at: Date;
}
/**
 * A single ABAC condition.
 * The `field` is a dot-path into the invocation parameters (e.g. "amount").
 * Operators: eq, neq, lt, lte, gt, gte, in, not_in
 */
export interface PolicyCondition {
    field: string;
    operator: 'eq' | 'neq' | 'lt' | 'lte' | 'gt' | 'gte' | 'in' | 'not_in';
    value: unknown;
}
export interface CreatePolicyInput {
    organizationId: string;
    agentId?: string;
    capabilityPattern?: string;
    effect: 'allow' | 'deny';
    conditions?: PolicyCondition[];
    requiresApproval?: boolean;
    description?: string;
}
export interface UpdatePolicyInput {
    agentId?: string | null;
    capabilityPattern?: string;
    effect?: 'allow' | 'deny';
    conditions?: PolicyCondition[];
    requiresApproval?: boolean;
    description?: string;
}
/**
 * Create a new policy in the organization.
 */
export declare function createPolicy(sql: postgres.Sql, input: CreatePolicyInput): Promise<PolicyRow>;
/**
 * Get a policy by its ID.
 */
export declare function getPolicyById(sql: postgres.Sql, policyId: string): Promise<PolicyRow | undefined>;
/**
 * List all policies for an organization with optional agent filter.
 */
export declare function listPolicies(sql: postgres.Sql, organizationId: string, agentId?: string, page?: number, pageSize?: number): Promise<{
    rows: PolicyRow[];
    total: number;
}>;
/**
 * Fetch all active policies applicable to a given agent + organization.
 * Returns both agent-specific policies and org-wide policies (agent_id IS NULL).
 * Used by the policy engine during invocation evaluation.
 */
export declare function getApplicablePolicies(sql: postgres.Sql, organizationId: string, agentId: string): Promise<PolicyRow[]>;
/**
 * Update an existing policy. Only provided fields are updated.
 */
export declare function updatePolicy(sql: postgres.Sql, policyId: string, organizationId: string, fields: UpdatePolicyInput): Promise<PolicyRow | undefined>;
/**
 * Delete a policy. Ownership enforced by organization_id.
 * Returns true if deleted, false if not found.
 */
export declare function deletePolicy(sql: postgres.Sql, policyId: string, organizationId: string): Promise<boolean>;
//# sourceMappingURL=policyRepository.d.ts.map