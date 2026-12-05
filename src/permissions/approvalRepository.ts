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
  /**
   * Canonical SHA-256 of the approved action claim (bounded action claims v2),
   * or NULL when the approval was granted without a claim. Binds the approval to
   * the agent's DECLARED INTENT, mirroring artifact_hash binding it to the tool.
   */
  claim_digest: string | null;
  status: 'approved' | 'revoked';
  approved_by: string | null;
  created_at: Date;
}

/**
 * Find an active approval that matches the capability, agent, the tool's CURRENT
 * artifact hash, AND the current claim digest. Org-wide approvals (agent_id IS
 * NULL) also apply.
 *
 * The claim digest is matched with IS NOT DISTINCT FROM so NULL (no claim)
 * matches NULL approvals — backward compatible with approvals granted before v2
 * — while a present digest matches only an approval granted for that exact
 * claim. Approving one claim therefore never satisfies a different claim.
 */
export async function getValidApproval(
  sql: postgres.Sql,
  params: { capabilityId: string; agentId: string; artifactHash: string; claimDigest?: string | null },
): Promise<ApprovalRow | undefined> {
  const claimDigest = params.claimDigest ?? null;
  const rows = await sql<ApprovalRow[]>`
    SELECT * FROM approvals
    WHERE capability_id = ${params.capabilityId}
      AND (agent_id = ${params.agentId} OR agent_id IS NULL)
      AND artifact_hash = ${params.artifactHash}
      AND claim_digest IS NOT DISTINCT FROM ${claimDigest}
      AND status = 'approved'
    LIMIT 1
  `;
  return rows[0];
}

/**
 * Does an approval exist for this capability/agent but bound to a DIFFERENT tool
 * (artifact hash) OR a DIFFERENT declared claim (claim digest)? If so, the
 * capability was approved once and the tool or the agent's intent has since
 * changed — worth saying so explicitly instead of a generic "needs approval".
 */
export async function hasStaleApproval(
  sql: postgres.Sql,
  params: { capabilityId: string; agentId: string; currentHash: string; currentClaimDigest?: string | null },
): Promise<boolean> {
  const currentClaimDigest = params.currentClaimDigest ?? null;
  const rows = await sql<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM approvals
      WHERE capability_id = ${params.capabilityId}
        AND (agent_id = ${params.agentId} OR agent_id IS NULL)
        AND (
          artifact_hash <> ${params.currentHash}
          OR claim_digest IS DISTINCT FROM ${currentClaimDigest}
        )
        AND status = 'approved'
    ) AS exists
  `;
  return rows[0]?.exists ?? false;
}

/**
 * Grant an approval bound to the tool's current artifact hash and, when the call
 * declared one, the claim digest. Binding both means a human approves an exact
 * (tool, declared intent) pair.
 */
export async function grantApproval(
  sql: postgres.Sql,
  params: {
    capabilityId: string;
    agentId?: string | null;
    artifactHash: string;
    claimDigest?: string | null;
    approvedBy?: string;
  },
): Promise<ApprovalRow> {
  const rows = await sql<ApprovalRow[]>`
    INSERT INTO approvals (capability_id, agent_id, artifact_hash, claim_digest, status, approved_by)
    VALUES (
      ${params.capabilityId},
      ${params.agentId ?? null},
      ${params.artifactHash},
      ${params.claimDigest ?? null},
      'approved',
      ${params.approvedBy ?? null}
    )
    RETURNING *
  `;
  return rows[0];
}
