import type postgres from 'postgres';
export interface ProviderRow {
    id: string;
    name: string;
    email: string;
    organization: string | null;
    permissions: string[];
    created_at: Date;
    updated_at: Date;
}
export interface CreateProviderInput {
    name: string;
    email: string;
    organization?: string;
}
/**
 * Create a new provider.
 * Returns the full row including the generated UUID.
 */
export declare function createProvider(sql: postgres.Sql, input: CreateProviderInput): Promise<ProviderRow>;
/**
 * Retrieve a provider by its UUID.
 */
export declare function getProvider(sql: postgres.Sql, providerId: string): Promise<ProviderRow | undefined>;
/**
 * Look up the provider associated with a given API key ID.
 * Joins api_keys → providers to resolve API key ownership.
 */
export declare function getProviderByApiKey(sql: postgres.Sql, apiKeyId: string): Promise<ProviderRow | undefined>;
//# sourceMappingURL=providerRepository.d.ts.map