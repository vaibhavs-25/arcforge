// ---------------------------------------------------------------------------
// Approval repository — approvals are bound to an artifact hash.
//
// An approval is granted for a capability AS IT WAS when reviewed, captured by
// its artifact hash. At invocation we look up an approval matching the tool's
// CURRENT hash. If the tool changed, no approval matches, and the call stays
// gated (fail closed). This is what closes the TOCTOU gap.
// ---------------------------------------------------------------------------

import type postgres from 'postgres';

export interface ApprovalRow {
  id: string;
  capability_id: string;
  agent_id: string | null;
  artifact_hash: string;
  status: 'approved' | 'revoked';
  approved_by: string | null;
  created_at: Date;
}

/**
 * Find an active approval that matches the capability, agent, and the tool's
 * CURRENT artifact hash. Org-wide approvals (agent_id IS NULL) also apply.
 */
export async function getValidApproval(
  sql: postgres.Sql,
  params: { capabilityId: string; agentId: string; artifactHash: string },
): Promise<ApprovalRow | undefined> {
  const rows = await sql<ApprovalRow[]>`
    SELECT * FROM approvals
    WHERE capability_id = ${params.capabilityId}
      AND (agent_id = ${params.agentId} OR agent_id IS NULL)
      AND artifact_hash = ${params.artifactHash}
      AND status = 'approved'
    LIMIT 1
  `;
  return rows[0];
}

/**
 * Does an approval exist for this capability/agent but for a DIFFERENT hash?
 * If so, the tool was approved once and has since changed — worth saying so
 * explicitly instead of a generic "needs approval".
 */
export async function hasStaleApproval(
  sql: postgres.Sql,
  params: { capabilityId: string; agentId: string; currentHash: string },
): Promise<boolean> {
  const rows = await sql<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM approvals
      WHERE capability_id = ${params.capabilityId}
        AND (agent_id = ${params.agentId} OR agent_id IS NULL)
        AND artifact_hash <> ${params.currentHash}
        AND status = 'approved'
    ) AS exists
  `;
  return rows[0]?.exists ?? false;
}

/**
 * Grant an approval bound to the tool's current artifact hash.
 */
export async function grantApproval(
  sql: postgres.Sql,
  params: {
    capabilityId: string;
    agentId?: string | null;
    artifactHash: string;
    approvedBy?: string;
  },
): Promise<ApprovalRow> {
  const rows = await sql<ApprovalRow[]>`
    INSERT INTO approvals (capability_id, agent_id, artifact_hash, status, approved_by)
    VALUES (
      ${params.capabilityId},
      ${params.agentId ?? null},
      ${params.artifactHash},
      'approved',
      ${params.approvedBy ?? null}
    )
    RETURNING *
  `;
  return rows[0];
}
