import type postgres from 'postgres';
export interface CapabilityRow {
    id: string;
    provider_id: string;
    name: string;
    description: string;
    input_schema: Record<string, unknown>;
    output_schema: Record<string, unknown>;
    invocation_method: Record<string, unknown>;
    current_version: number;
    reliability_score: number;
    maintenance_status: string;
    category: string | null;
    spec_id: string | null;
    metadata: Record<string, unknown>;
    successful_invocations: number;
    failed_invocations: number;
    risk_level: string;
    requires_approval: boolean;
    created_at: Date;
    updated_at: Date;
}
export interface CreateCapabilityInput {
    providerId: string;
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    outputSchema: Record<string, unknown>;
    invocationMethod: Record<string, unknown>;
    category?: string;
    metadata?: Record<string, unknown>;
    specId?: string;
    /** Risk classification from the extraction engine: 'low' | 'medium' | 'high' */
    riskLevel?: string;
    /** Whether human approval is required before execution */
    requiresApproval?: boolean;
}
/**
 * Calculate reliability score as `successful / (successful + failed)`.
 * Returns 1.0 when total = 0 (no invocations yet).
 *
 * Requirement 8.7
 */
export declare function calculateReliabilityScore(successful: number, failed: number): number;
/**
 * Insert a new capability record.
 * Returns the full row after insertion.
 *
 * Requirements: 1.1, 1.4, 1.5
 */
export declare function createCapability(sql: postgres.Sql, input: CreateCapabilityInput): Promise<CapabilityRow>;
/**
 * Retrieve a single capability by its ID.
 * Returns `undefined` if not found.
 */
export declare function getCapabilityById(sql: postgres.Sql, capabilityId: string): Promise<CapabilityRow | undefined>;
/**
 * Check whether a capability name already exists for a given provider.
 * Returns `true` if the name is already taken.
 *
 * Requirement 1.2
 */
export declare function checkNameUniqueness(sql: postgres.Sql, providerId: string, name: string): Promise<boolean>;
/**
 * Update a capability record (partial update).
 * Only provided fields are updated; `updated_at` is always refreshed.
 */
export declare function updateCapability(sql: postgres.Sql, capabilityId: string, fields: Partial<Pick<CreateCapabilityInput, 'description' | 'inputSchema' | 'outputSchema' | 'invocationMethod' | 'category' | 'metadata'>> & {
    maintenanceStatus?: string;
}): Promise<CapabilityRow | undefined>;
/**
 * Search capabilities in the database using SQL filters.
 * This is the DB-only search path (OpenSearch hybrid search is in searchClient.ts).
 */
export declare function searchCapabilitiesDb(sql: postgres.Sql, filters: {
    providerId?: string;
    category?: string;
    maintenanceStatus?: string;
    minReliability?: number;
}, page?: number, pageSize?: number): Promise<{
    rows: CapabilityRow[];
    total: number;
}>;
/**
 * Increment successful invocation counter and recalculate reliability score.
 *
 * Requirement 8.6
 */
export declare function incrementSuccessCounter(sql: postgres.Sql, capabilityId: string): Promise<CapabilityRow | undefined>;
/**
 * Increment failed invocation counter and recalculate reliability score.
 *
 * Requirement 8.7
 */
export declare function incrementFailureCounter(sql: postgres.Sql, capabilityId: string): Promise<CapabilityRow | undefined>;
//# sourceMappingURL=repository.d.ts.map