// ---------------------------------------------------------------------------
// Permission Engine — Policy Repository
// Data access layer for the `policies` table (migration 003_add_policies.sql)
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Repository functions
// ---------------------------------------------------------------------------
function mapPolicyRow(row) {
    if (!row)
        return row;
    return {
        ...row,
        conditions: typeof row.conditions === 'string' ? JSON.parse(row.conditions) : row.conditions,
    };
}
function mapPolicyRowOrUndefined(row) {
    if (!row)
        return undefined;
    return mapPolicyRow(row);
}
/**
 * Create a new policy in the organization.
 */
export async function createPolicy(sql, input) {
    const rows = await sql `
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
export async function getPolicyById(sql, policyId) {
    const rows = await sql `
    SELECT * FROM policies WHERE id = ${policyId}
  `;
    return mapPolicyRowOrUndefined(rows[0]);
}
/**
 * List all policies for an organization with optional agent filter.
 */
export async function listPolicies(sql, organizationId, agentId, page = 1, pageSize = 50) {
    const offset = (page - 1) * pageSize;
    if (agentId) {
        // Policies that apply to this specific agent OR to all agents (agent_id IS NULL)
        const countRows = await sql `
      SELECT COUNT(*)::int AS total
      FROM policies
      WHERE organization_id = ${organizationId}
        AND (agent_id = ${agentId} OR agent_id IS NULL)
    `;
        const total = countRows[0].total;
        const rows = await sql `
      SELECT * FROM policies
      WHERE organization_id = ${organizationId}
        AND (agent_id = ${agentId} OR agent_id IS NULL)
      ORDER BY created_at DESC
      LIMIT ${pageSize} OFFSET ${offset}
    `;
        return { rows: rows.map(mapPolicyRow), total };
    }
    // All policies for the organization
    const countRows = await sql `
    SELECT COUNT(*)::int AS total FROM policies
    WHERE organization_id = ${organizationId}
  `;
    const total = countRows[0].total;
    const rows = await sql `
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
export async function getApplicablePolicies(sql, organizationId, agentId) {
    const rows = await sql `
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
export async function updatePolicy(sql, policyId, organizationId, fields) {
    const updates = ['updated_at = NOW()'];
    const values = [];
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
    const rows = await sql.unsafe(query, values);
    return mapPolicyRowOrUndefined(rows[0]);
}
/**
 * Delete a policy. Ownership enforced by organization_id.
 * Returns true if deleted, false if not found.
 */
export async function deletePolicy(sql, policyId, organizationId) {
    const rows = await sql `
    DELETE FROM policies
    WHERE id = ${policyId} AND organization_id = ${organizationId}
    RETURNING id
  `;
    return rows.length > 0;
}
//# sourceMappingURL=policyRepository.js.map