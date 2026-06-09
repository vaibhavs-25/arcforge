// ---------------------------------------------------------------------------
// Provider repository — data access layer for the `providers` table.
// Requirements: 9.6
// ---------------------------------------------------------------------------

import type postgres from 'postgres';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Repository functions
// ---------------------------------------------------------------------------

/**
 * Create a new provider.
 * Returns the full row including the generated UUID.
 */
export async function createProvider(
  sql: postgres.Sql,
  input: CreateProviderInput,
): Promise<ProviderRow> {
  const rows = await sql<ProviderRow[]>`
    INSERT INTO providers (name, email, organization)
    VALUES (${input.name}, ${input.email}, ${input.organization ?? null})
    RETURNING *
  `;
  return rows[0];
}

/**
 * Retrieve a provider by its UUID.
 */
export async function getProvider(
  sql: postgres.Sql,
  providerId: string,
): Promise<ProviderRow | undefined> {
  const rows = await sql<ProviderRow[]>`
    SELECT * FROM providers WHERE id = ${providerId}
  `;
  return rows[0];
}

/**
 * Look up the provider associated with a given API key ID.
 * Joins api_keys → providers to resolve API key ownership.
 */
export async function getProviderByApiKey(
  sql: postgres.Sql,
  apiKeyId: string,
): Promise<ProviderRow | undefined> {
  const rows = await sql<ProviderRow[]>`
    SELECT p.* FROM providers p
    INNER JOIN api_keys ak ON ak.provider_id = p.id
    WHERE ak.id = ${apiKeyId} AND ak.status = 'active'
  `;
  return rows[0];
}
