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
export declare function getActiveAgentsSummary(sql: postgres.Sql, organizationId: string): Promise<AgentSummary[]>;
/**
 * Get timeline events (tool calls and decisions) for a specific agent.
 */
export declare function getAgentTimeline(sql: postgres.Sql, organizationId: string, agentId: string, page?: number, pageSize?: number): Promise<{
    rows: TimelineEvent[];
    total: number;
}>;
/**
 * Get usage and reliability stats for a specific capability.
 */
export declare function getCapabilityUsageStats(sql: postgres.Sql, organizationId: string, capabilityId: string): Promise<CapabilityUsageStats | null>;
/**
 * Get list of blocked/denied capability invocations for audit.
 */
export declare function getBlockedInvocations(sql: postgres.Sql, organizationId: string, page?: number, pageSize?: number): Promise<{
    rows: BlockedEvent[];
    total: number;
}>;
//# sourceMappingURL=repository.d.ts.map