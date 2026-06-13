import type postgres from 'postgres';

export interface AgentSummary {
  agentId: string;
  totalCalls: number;
  successCalls: number;
  failedCalls: number;
  lastActive: Date;
}

export interface TimelineEvent {
  id: string;
  capabilityId: string;
  capabilityName: string;
  versionNumber: number;
  status: string;
  latencyMs: number | null;
  errorCode: string | null;
  policyDecision: string | null;
  parameters: Record<string, unknown> | null;
  invokedAt: Date;
}

export interface CapabilityUsageStats {
  totalCalls: number;
  successCalls: number;
  failedCalls: number;
  avgLatencyMs: number;
  reliabilityScore: number;
}

export interface BlockedEvent {
  id: string;
  capabilityId: string;
  capabilityName: string;
  agentId: string | null;
  policyDecision: string | null;
  parameters: Record<string, unknown> | null;
  errorCode: string | null;
  invokedAt: Date;
}

/**
 * List all active agents and their tool call summaries for an organization.
 */
export async function getActiveAgentsSummary(
  sql: postgres.Sql,
  organizationId: string,
): Promise<AgentSummary[]> {
  const rows = await sql`
    SELECT
      agent_id,
      COUNT(*)::int as total_calls,
      SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END)::int as success_calls,
      SUM(CASE WHEN status = 'failure' THEN 1 ELSE 0 END)::int as failed_calls,
      MAX(invoked_at) as last_active
    FROM invocation_records
    WHERE caller_id = ${organizationId} AND agent_id IS NOT NULL
    GROUP BY agent_id
    ORDER BY last_active DESC
  `;

  return rows.map((r) => ({
    agentId: r.agent_id,
    totalCalls: r.total_calls,
    successCalls: r.success_calls,
    failedCalls: r.failed_calls,
    lastActive: r.last_active,
  }));
}

/**
 * Get timeline events (tool calls and decisions) for a specific agent.
 */
export async function getAgentTimeline(
  sql: postgres.Sql,
  organizationId: string,
  agentId: string,
  page: number = 1,
  pageSize: number = 20,
): Promise<{ rows: TimelineEvent[]; total: number }> {
  const offset = (page - 1) * pageSize;

  const countRow = await sql`
    SELECT COUNT(*)::int as total
    FROM invocation_records
    WHERE caller_id = ${organizationId} AND agent_id = ${agentId}
  `;
  const total = countRow[0]?.total ?? 0;

  const rows = await sql`
    SELECT
      ir.id,
      ir.capability_id,
      c.name as capability_name,
      ir.version_number,
      ir.status,
      ir.latency_ms,
      ir.error_code,
      ir.policy_decision,
      ir.parameters,
      ir.invoked_at
    FROM invocation_records ir
    LEFT JOIN capabilities c ON ir.capability_id = c.id
    WHERE ir.caller_id = ${organizationId} AND ir.agent_id = ${agentId}
    ORDER BY ir.invoked_at DESC
    LIMIT ${pageSize} OFFSET ${offset}
  `;

  return {
    total,
    rows: rows.map((r) => ({
      id: r.id,
      capabilityId: r.capability_id,
      capabilityName: r.capability_name ?? 'unknown',
      versionNumber: r.version_number,
      status: r.status,
      latencyMs: r.latency_ms,
      errorCode: r.error_code,
      policyDecision: r.policy_decision,
      parameters: r.parameters,
      invokedAt: r.invoked_at,
    })),
  };
}

/**
 * Get usage and reliability stats for a specific capability.
 */
export async function getCapabilityUsageStats(
  sql: postgres.Sql,
  organizationId: string,
  capabilityId: string,
): Promise<CapabilityUsageStats | null> {
  // Verify ownership of the capability
  const capCheck = await sql`
    SELECT 1 FROM capabilities
    WHERE id = ${capabilityId} AND provider_id = ${organizationId}
  `;
  if (capCheck.length === 0) return null;

  const statsRow = await sql`
    SELECT
      COUNT(*)::int as total_calls,
      SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END)::int as success_calls,
      SUM(CASE WHEN status = 'failure' THEN 1 ELSE 0 END)::int as failed_calls,
      COALESCE(AVG(latency_ms), 0)::float as avg_latency
    FROM invocation_records
    WHERE capability_id = ${capabilityId} AND caller_id = ${organizationId}
  `;

  const s = statsRow[0];
  const total = s.total_calls ?? 0;
  const success = s.success_calls ?? 0;
  const failed = s.failed_calls ?? 0;

  const reliabilityScore = total === 0 ? 1.0 : success / (success + failed);

  return {
    totalCalls: total,
    successCalls: success,
    failedCalls: failed,
    avgLatencyMs: Math.round(s.avg_latency * 10) / 10,
    reliabilityScore,
  };
}

/**
 * Get list of blocked/denied capability invocations for audit.
 */
export async function getBlockedInvocations(
  sql: postgres.Sql,
  organizationId: string,
  page: number = 1,
  pageSize: number = 20,
): Promise<{ rows: BlockedEvent[]; total: number }> {
  const offset = (page - 1) * pageSize;

  const countRow = await sql`
    SELECT COUNT(*)::int as total
    FROM invocation_records
    WHERE caller_id = ${organizationId}
      AND (status = 'rejected' OR policy_decision = 'deny' OR policy_decision = 'approval_required')
  `;
  const total = countRow[0]?.total ?? 0;

  const rows = await sql`
    SELECT
      ir.id,
      ir.capability_id,
      c.name as capability_name,
      ir.agent_id,
      ir.policy_decision,
      ir.parameters,
      ir.error_code,
      ir.invoked_at
    FROM invocation_records ir
    LEFT JOIN capabilities c ON ir.capability_id = c.id
    WHERE ir.caller_id = ${organizationId}
      AND (ir.status = 'rejected' OR ir.policy_decision = 'deny' OR ir.policy_decision = 'approval_required')
    ORDER BY ir.invoked_at DESC
    LIMIT ${pageSize} OFFSET ${offset}
  `;

  return {
    total,
    rows: rows.map((r) => ({
      id: r.id,
      capabilityId: r.capability_id,
      capabilityName: r.capability_name ?? 'unknown',
      agentId: r.agent_id,
      policyDecision: r.policy_decision,
      parameters: r.parameters,
      errorCode: r.error_code,
      invokedAt: r.invoked_at,
    })),
  };
}
