import type postgres from 'postgres';
export interface VersionRow {
    id: string;
    capability_id: string;
    version_number: number;
    input_schema: Record<string, unknown>;
    output_schema: Record<string, unknown>;
    invocation_method: Record<string, unknown>;
    maintenance_status: string;
    changelog: string | null;
    created_at: Date;
}
export interface CreateVersionInput {
    capabilityId: string;
    inputSchema: Record<string, unknown>;
    outputSchema: Record<string, unknown>;
    invocationMethod: Record<string, unknown>;
    changelog?: string;
}
/**
 * Create a new version for a capability.
 * Assigns the next sequential version number automatically.
 *
 * Requirement 3.1: sequential integer version numbering
 */
export declare function createVersion(sql: postgres.Sql, input: CreateVersionInput): Promise<VersionRow>;
/**
 * Retrieve a specific version of a capability.
 *
 * Requirement 3.5: return specific active version
 */
export declare function getVersion(sql: postgres.Sql, capabilityId: string, versionNumber: number): Promise<VersionRow | undefined>;
/**
 * List all versions of a capability, ordered by version number descending.
 */
export declare function listVersions(sql: postgres.Sql, capabilityId: string): Promise<VersionRow[]>;
/**
 * Get the latest version with status 'active'.
 *
 * Requirement 3.4: unversioned requests return latest active version
 */
export declare function getLatestActiveVersion(sql: postgres.Sql, capabilityId: string): Promise<VersionRow | undefined>;
/**
 * Deprecate a version — sets maintenance_status to 'deprecated'.
 *
 * Requirement 3.8: mark deprecated and remove as default for new consumers
 */
export declare function deprecateVersion(sql: postgres.Sql, capabilityId: string, versionNumber: number): Promise<VersionRow | undefined>;
/**
 * Get all available version numbers for a capability.
 * Used when returning a 404 with the list of available versions.
 *
 * Requirement 3.7
 */
export declare function getAvailableVersionNumbers(sql: postgres.Sql, capabilityId: string): Promise<number[]>;
//# sourceMappingURL=versionRepository.d.ts.map