// ---------------------------------------------------------------------------
// Provider repository — data access layer for the `providers` table.
// Requirements: 9.6
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Repository functions
// ---------------------------------------------------------------------------
/**
 * Create a new provider.
 * Returns the full row including the generated UUID.
 */
export async function createProvider(sql, input) {
    const rows = await sql `
    INSERT INTO providers (name, email, organization)
    VALUES (${input.name}, ${input.email}, ${input.organization ?? null})
    RETURNING *
  `;
    return rows[0];
}
/**
 * Retrieve a provider by its UUID.
 */
export async function getProvider(sql, providerId) {
    const rows = await sql `
    SELECT * FROM providers WHERE id = ${providerId}
  `;
    return rows[0];
}
/**
 * Look up the provider associated with a given API key ID.
 * Joins api_keys → providers to resolve API key ownership.
 */
export async function getProviderByApiKey(sql, apiKeyId) {
    const rows = await sql `
    SELECT p.* FROM providers p
    INNER JOIN api_keys ak ON ak.provider_id = p.id
    WHERE ak.id = ${apiKeyId} AND ak.status = 'active'
  `;
    return rows[0];
}
//# sourceMappingURL=providerRepository.js.map