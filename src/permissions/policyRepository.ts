// ---------------------------------------------------------------------------
// Permission Engine — Policy Repository
// Data access layer for the `policies` table (migration 003_add_policies.sql)
// ---------------------------------------------------------------------------

import type postgres from 'postgres';
import type { VelocityLimit } from '../common/velocity.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PolicyRow {
  id: string;
  organization_id: string;
  agent_id: string | null;
  capability_pattern: string;
  effect: 'allow' | 'deny';
  conditions: PolicyCondition[];
  requires_approval: boolean;
  /** Optional rolling-window budget (spend/count) enforced on allowed calls. */
  velocity: VelocityLimit | null;
  description: string | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * A single ABAC condition.
 * The `field` is a dot-path into the invocation parameters (e.g. "amount").
 * Operators: eq, neq, lt, lte, gt, gte, in, not_in, host_in, not_host_in,
 *            domain_in, not_domain_in
 *   - host_in:       value is a URL; its host must be (or be a subdomain of) one
 *                    of the allowed domains. Allowlists a URL argument (redirect,
 *                    webhook).
 *   - not_host_in:   negation of host_in; matches when the host is NOT allowed.
 *                    Fails closed (matches) on an unparseable URL, so it is safe
 *                    for deny-style policies.
 *   - domain_in:     value is an email; its domain must be (or be a subdomain of)
 *                    one of the allowed domains. Allowlists a recipient address.
 *   - not_domain_in: negation of domain_in, with the same fail-closed behavior.
 */
export interface PolicyCondition {
  field: string;
  operator:
    | 'eq' | 'neq' | 'lt' | 'lte' | 'gt' | 'gte' | 'in' | 'not_in'
    | 'host_in' | 'not_host_in' | 'domain_in' | 'not_domain_in';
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

// ---------------------------------------------------------------------------
// Repository functions
// ---------------------------------------------------------------------------

function mapPolicyRow(row: any): PolicyRow {
  if (!row) return row;
  return {
    ...row,
    conditions: typeof row.conditions === 'string' ? JSON.parse(row.conditions) : row.conditions,
    velocity: row.velocity == null
      ? null
      : (typeof row.velocity === 'string' ? JSON.parse(row.velocity) : row.velocity),
  };
}

function mapPolicyRowOrUndefined(row: any): PolicyRow | undefined {
  if (!row) return undefined;
  return mapPolicyRow(row);
}

/**
 * Create a new policy in the organization.
 */
export async function createPolicy(
  sql: postgres.Sql,
  input: CreatePolicyInput,
): Promise<PolicyRow> {
  const rows = await sql<PolicyRow[]>`
    INSERT INTO policies (
      organization_id,
      agent_id,
      capability_pattern,
      effect,
      conditions,
      requires_approval,
      description
    ) VALUES (
      ${input.organizationId},
      ${input.agentId ?? null},
      ${input.capabilityPattern ?? '*'},
      ${input.effect},
      ${JSON.stringify(input.conditions ?? [])}::jsonb,
      ${input.requiresApproval ?? false},
      ${input.description ?? null}
    )
    RETURNING *
  `;
  return mapPolicyRow(rows[0]);
}

/**
 * Get a policy by its ID.
 */
export async function getPolicyById(
  sql: postgres.Sql,
  policyId: string,
): Promise<PolicyRow | undefined> {
  const rows = await sql<PolicyRow[]>`
    SELECT * FROM policies WHERE id = ${policyId}
  `;
  return mapPolicyRowOrUndefined(rows[0]);
}

/**
 * List all policies for an organization with optional agent filter.
 */
export async function listPolicies(
  sql: postgres.Sql,
  organizationId: string,
  agentId?: string,
  page: number = 1,
  pageSize: number = 50,
): Promise<{ rows: PolicyRow[]; total: number }> {
  const offset = (page - 1) * pageSize;

  if (agentId) {
    // Policies that apply to this specific agent OR to all agents (agent_id IS NULL)
    const countRows = await sql<{ total: number }[]>`
      SELECT COUNT(*)::int AS total
      FROM policies
      WHERE organization_id = ${organizationId}
        AND (agent_id = ${agentId} OR agent_id IS NULL)
    `;
    const total = countRows[0].total;

    const rows = await sql<PolicyRow[]>`
      SELECT * FROM policies
      WHERE organization_id = ${organizationId}
        AND (agent_id = ${agentId} OR agent_id IS NULL)
      ORDER BY created_at DESC
      LIMIT ${pageSize} OFFSET ${offset}
    `;
    return { rows: rows.map(mapPolicyRow), total };
  }

  // All policies for the organization
  const countRows = await sql<{ total: number }[]>`
    SELECT COUNT(*)::int AS total FROM policies
    WHERE organization_id = ${organizationId}
  `;
  const total = countRows[0].total;

  const rows = await sql<PolicyRow[]>`
    SELECT * FROM policies
    WHERE organization_id = ${organizationId}
    ORDER BY created_at DESC
    LIMIT ${pageSize} OFFSET ${offset}
  `;
  return { rows: rows.map(mapPolicyRow), total };
}

/**
 * Fetch all active policies applicable to a given agent + organization.
 * Returns both agent-specific policies and org-wide policies (agent_id IS NULL).
 * Used by the policy engine during invocation evaluation.
 */
export async function getApplicablePolicies(
  sql: postgres.Sql,
  organizationId: string,
  agentId: string,
): Promise<PolicyRow[]> {
  const rows = await sql<PolicyRow[]>`
    SELECT * FROM policies
    WHERE organization_id = ${organizationId}
      AND (agent_id = ${agentId} OR agent_id IS NULL)
    ORDER BY
      -- Agent-specific policies take precedence over org-wide ones
      CASE WHEN agent_id IS NOT NULL THEN 0 ELSE 1 END ASC,
      created_at ASC
  `;
  return rows.map(mapPolicyRow);
}

/**
 * Update an existing policy. Only provided fields are updated.
 */
export async function updatePolicy(
  sql: postgres.Sql,
  policyId: string,
  organizationId: string,
  fields: UpdatePolicyInput,
): Promise<PolicyRow | undefined> {
  const updates: string[] = ['updated_at = NOW()'];
  const values: unknown[] = [];

  if (fields.agentId !== undefined) {
    values.push(fields.agentId);
    updates.push(`agent_id = $${values.length}`);
  }
  if (fields.capabilityPattern !== undefined) {
    values.push(fields.capabilityPattern);
    updates.push(`capability_pattern = $${values.length}`);
  }
  if (fields.effect !== undefined) {
    values.push(fields.effect);
    updates.push(`effect = $${values.length}`);
  }
  if (fields.conditions !== undefined) {
    values.push(JSON.stringify(fields.conditions));
    updates.push(`conditions = $${values.length}::jsonb`);
  }
  if (fields.requiresApproval !== undefined) {
    values.push(fields.requiresApproval);
    updates.push(`requires_approval = $${values.length}`);
  }
  if (fields.description !== undefined) {
    values.push(fields.description);
    updates.push(`description = $${values.length}`);
  }

  values.push(policyId, organizationId);
  const query = `
    UPDATE policies SET ${updates.join(', ')}
    WHERE id = $${values.length - 1} AND organization_id = $${values.length}
    RETURNING *
  `;

  const rows = await sql.unsafe(query, values as string[]) as PolicyRow[];
  return mapPolicyRowOrUndefined(rows[0]);
}

/**
 * Delete a policy. Ownership enforced by organization_id.
 * Returns true if deleted, false if not found.
 */
export async function deletePolicy(
  sql: postgres.Sql,
  policyId: string,
  organizationId: string,
): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    DELETE FROM policies
    WHERE id = ${policyId} AND organization_id = ${organizationId}
    RETURNING id
  `;
  return rows.length > 0;
}
