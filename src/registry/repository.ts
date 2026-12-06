// ---------------------------------------------------------------------------
// Capability repository — data access layer for the `capabilities` table.
// Requirements: 1.1, 1.2, 1.4, 1.5, 8.6, 8.7
// ---------------------------------------------------------------------------

import type postgres from 'postgres';
import { CapabilityConstraints } from '../common/constants.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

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
  /**
   * Opt-in enforcement: when true, a side-effecting call is denied unless it
   * carries an idempotency key, so a looped/retried agent cannot double-execute.
   * Default false (migration 007); unset on older rows reads as falsy.
   */
  requires_idempotency_key?: boolean;
  /**
   * Opt-in posture: when true, a call to this capability that matches no allow
   * policy (NO_POLICY) is denied rather than allowed through. Default false
   * (migration 007). The global POLICY_DEFAULT_DENY env flag has the same effect
   * for every capability. default_deny always wins over default_allow (deny beats
   * allow).
   */
  default_deny?: boolean;
  /**
   * Opt-out of the default-deny posture: when true, a call to this capability
   * that matches no allow policy (NO_POLICY) PROCEEDS instead of being denied.
   * Default false (migration 008). The global POLICY_DEFAULT_ALLOW env flag has
   * the same effect for every capability; a per-capability default_allow wins
   * over the env flag, and default_deny overrides both (deny beats allow).
   */
  default_allow?: boolean;
  /**
   * Opt-in enforcement (bounded action claims v2): when true, a call must carry
   * a declared `claim` in its body. Without one the gateway cannot review the
   * agent's intent, so the call is denied with CLAIM_REQUIRED. Default false
   * (migration 009); unset on older rows reads as falsy, so behavior is
   * unchanged for capabilities that do not opt in.
   */
  requires_claim?: boolean;
  /**
   * Opt-in (server-held facts, bounded action claims v2 item 5): a rule set that
   * verifies the request against the customer's system of truth through a
   * generic FactSource port. Normalized to FactRule[] by parseFactRules. NULL /
   * undefined (the default, migration 010) means the fact-verification stage is
   * skipped, so behavior is unchanged for capabilities that do not opt in.
   */
  fact_rules?: unknown;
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

// ---------------------------------------------------------------------------
// Reliability score calculation (design §Key Algorithms)
// ---------------------------------------------------------------------------

/**
 * Calculate reliability score as `successful / (successful + failed)`.
 * Returns 1.0 when total = 0 (no invocations yet).
 *
 * Requirement 8.7
 */
export function calculateReliabilityScore(successful: number, failed: number): number {
  const total = successful + failed;
  if (total === 0) return 1.0;
  return Math.round((successful / total) * 10000) / 10000;
}

// ---------------------------------------------------------------------------
// Repository functions
// ---------------------------------------------------------------------------

/**
 * Insert a new capability record.
 * Returns the full row after insertion.
 *
 * Requirements: 1.1, 1.4, 1.5
 */
export async function createCapability(
  sql: postgres.Sql,
  input: CreateCapabilityInput,
): Promise<CapabilityRow> {
  const rows = await sql<CapabilityRow[]>`
    INSERT INTO capabilities (
      provider_id,
      name,
      description,
      input_schema,
      output_schema,
      invocation_method,
      category,
      spec_id,
      metadata,
      reliability_score,
      maintenance_status,
      risk_level,
      requires_approval
    ) VALUES (
      ${input.providerId},
      ${input.name},
      ${input.description},
      ${JSON.stringify(input.inputSchema)}::jsonb,
      ${JSON.stringify(input.outputSchema)}::jsonb,
      ${JSON.stringify(input.invocationMethod)}::jsonb,
      ${input.category ?? null},
      ${input.specId ?? null},
      ${JSON.stringify(input.metadata ?? {})}::jsonb,
      ${CapabilityConstraints.INITIAL_RELIABILITY_SCORE},
      ${CapabilityConstraints.INITIAL_MAINTENANCE_STATUS},
      ${input.riskLevel ?? 'low'},
      ${input.requiresApproval ?? false}
    )
    RETURNING *
  `;

  return rows[0];
}

/**
 * Retrieve a single capability by its ID.
 * Returns `undefined` if not found.
 */
export async function getCapabilityById(
  sql: postgres.Sql,
  capabilityId: string,
): Promise<CapabilityRow | undefined> {
  const rows = await sql<CapabilityRow[]>`
    SELECT * FROM capabilities WHERE id = ${capabilityId}
  `;
  return rows[0];
}

/**
 * Check whether a capability name already exists for a given provider.
 * Returns `true` if the name is already taken.
 *
 * Requirement 1.2
 */
export async function checkNameUniqueness(
  sql: postgres.Sql,
  providerId: string,
  name: string,
): Promise<boolean> {
  const rows = await sql<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM capabilities
      WHERE provider_id = ${providerId} AND name = ${name}
    ) AS exists
  `;
  return rows[0].exists;
}

/**
 * Update a capability record (partial update).
 * Only provided fields are updated; `updated_at` is always refreshed.
 */
export async function updateCapability(
  sql: postgres.Sql,
  capabilityId: string,
  fields: Partial<Pick<
    CreateCapabilityInput,
    'description' | 'inputSchema' | 'outputSchema' | 'invocationMethod' | 'category' | 'metadata'
  >> & { maintenanceStatus?: string },
): Promise<CapabilityRow | undefined> {
  // Build SET clause dynamically — only include provided fields.
  // We use a transaction-safe pattern: update updated_at regardless.
  const updates: string[] = ['updated_at = NOW()'];
  const values: (string | number | null)[] = [];

  if (fields.description !== undefined) {
    values.push(fields.description);
    updates.push(`description = $${values.length}`);
  }
  if (fields.inputSchema !== undefined) {
    values.push(JSON.stringify(fields.inputSchema));
    updates.push(`input_schema = $${values.length}::jsonb`);
  }
  if (fields.outputSchema !== undefined) {
    values.push(JSON.stringify(fields.outputSchema));
    updates.push(`output_schema = $${values.length}::jsonb`);
  }
  if (fields.invocationMethod !== undefined) {
    values.push(JSON.stringify(fields.invocationMethod));
    updates.push(`invocation_method = $${values.length}::jsonb`);
  }
  if (fields.category !== undefined) {
    values.push(fields.category);
    updates.push(`category = $${values.length}`);
  }
  if (fields.metadata !== undefined) {
    values.push(JSON.stringify(fields.metadata));
    updates.push(`metadata = $${values.length}::jsonb`);
  }
  if (fields.maintenanceStatus !== undefined) {
    values.push(fields.maintenanceStatus);
    updates.push(`maintenance_status = $${values.length}`);
  }

  // Use unsafe for the dynamic query, but values are still parameterized
  const query = `UPDATE capabilities SET ${updates.join(', ')} WHERE id = $${values.length + 1} RETURNING *`;
  values.push(capabilityId);

  const rows = await sql.unsafe(query, values) as CapabilityRow[];
  return rows[0];
}

/**
 * Search capabilities in the database using SQL filters.
 * This is the DB-only search path (OpenSearch hybrid search is in searchClient.ts).
 */
export async function searchCapabilitiesDb(
  sql: postgres.Sql,
  filters: {
    providerId?: string;
    category?: string;
    maintenanceStatus?: string;
    minReliability?: number;
  },
  page: number = 1,
  pageSize: number = 20,
): Promise<{ rows: CapabilityRow[]; total: number }> {
  const offset = (page - 1) * pageSize;

  // Build WHERE clauses dynamically
  const conditions: string[] = [];
  const values: (string | number | null)[] = [];

  if (filters.providerId) {
    values.push(filters.providerId);
    conditions.push(`provider_id = $${values.length}`);
  }
  if (filters.category) {
    values.push(filters.category);
    conditions.push(`category = $${values.length}`);
  }
  if (filters.maintenanceStatus) {
    values.push(filters.maintenanceStatus);
    conditions.push(`maintenance_status = $${values.length}`);
  } else {
    // Hide retired (soft-deleted) capabilities from the default catalog listing.
    // Callers can still target them explicitly with ?status=retired.
    values.push('retired');
    conditions.push(`maintenance_status <> $${values.length}`);
  }
  if (filters.minReliability !== undefined) {
    values.push(filters.minReliability);
    conditions.push(`reliability_score >= $${values.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  // Count total matches
  const countQuery = `SELECT COUNT(*)::int AS total FROM capabilities ${whereClause}`;
  const countResult = await sql.unsafe(countQuery, values) as { total: number }[];
  const total = countResult[0].total;

  // Fetch page
  const dataQuery = `SELECT * FROM capabilities ${whereClause} ORDER BY created_at DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`;
  values.push(pageSize, offset);
  const rows = await sql.unsafe(dataQuery, values) as CapabilityRow[];

  return { rows, total };
}

/**
 * Increment successful invocation counter and recalculate reliability score.
 *
 * Requirement 8.6
 */
export async function incrementSuccessCounter(
  sql: postgres.Sql,
  capabilityId: string,
): Promise<CapabilityRow | undefined> {
  const rows = await sql<CapabilityRow[]>`
    UPDATE capabilities
    SET
      successful_invocations = successful_invocations + 1,
      reliability_score = ROUND(
        CAST(
          (successful_invocations + 1)::float /
          NULLIF((successful_invocations + 1 + failed_invocations)::float, 0)
        AS numeric), 4
      ),
      updated_at = NOW()
    WHERE id = ${capabilityId}
    RETURNING *
  `;
  return rows[0];
}

/**
 * Increment failed invocation counter and recalculate reliability score.
 *
 * Requirement 8.7
 */
export async function incrementFailureCounter(
  sql: postgres.Sql,
  capabilityId: string,
): Promise<CapabilityRow | undefined> {
  const rows = await sql<CapabilityRow[]>`
    UPDATE capabilities
    SET
      failed_invocations = failed_invocations + 1,
      reliability_score = ROUND(
        CAST(
          successful_invocations::float /
          NULLIF((successful_invocations + failed_invocations + 1)::float, 0)
        AS numeric), 4
      ),
      updated_at = NOW()
    WHERE id = ${capabilityId}
    RETURNING *
  `;
  return rows[0];
}
