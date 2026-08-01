// ---------------------------------------------------------------------------
// Capability repository — data access layer for the `capabilities` table.
// Requirements: 1.1, 1.2, 1.4, 1.5, 8.6, 8.7
// ---------------------------------------------------------------------------
import { CapabilityConstraints } from '../common/constants.js';
// ---------------------------------------------------------------------------
// Reliability score calculation (design §Key Algorithms)
// ---------------------------------------------------------------------------
/**
 * Calculate reliability score as `successful / (successful + failed)`.
 * Returns 1.0 when total = 0 (no invocations yet).
 *
 * Requirement 8.7
 */
export function calculateReliabilityScore(successful, failed) {
    const total = successful + failed;
    if (total === 0)
        return 1.0;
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
export async function createCapability(sql, input) {
    const rows = await sql `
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
export async function getCapabilityById(sql, capabilityId) {
    const rows = await sql `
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
export async function checkNameUniqueness(sql, providerId, name) {
    const rows = await sql `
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
export async function updateCapability(sql, capabilityId, fields) {
    // Build SET clause dynamically — only include provided fields.
    // We use a transaction-safe pattern: update updated_at regardless.
    const updates = ['updated_at = NOW()'];
    const values = [];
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
    const rows = await sql.unsafe(query, values);
    return rows[0];
}
/**
 * Search capabilities in the database using SQL filters.
 * This is the DB-only search path (OpenSearch hybrid search is in searchClient.ts).
 */
export async function searchCapabilitiesDb(sql, filters, page = 1, pageSize = 20) {
    const offset = (page - 1) * pageSize;
    // Build WHERE clauses dynamically
    const conditions = [];
    const values = [];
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
    }
    else {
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
    const countResult = await sql.unsafe(countQuery, values);
    const total = countResult[0].total;
    // Fetch page
    const dataQuery = `SELECT * FROM capabilities ${whereClause} ORDER BY created_at DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`;
    values.push(pageSize, offset);
    const rows = await sql.unsafe(dataQuery, values);
    return { rows, total };
}
/**
 * Increment successful invocation counter and recalculate reliability score.
 *
 * Requirement 8.6
 */
export async function incrementSuccessCounter(sql, capabilityId) {
    const rows = await sql `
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
export async function incrementFailureCounter(sql, capabilityId) {
    const rows = await sql `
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
//# sourceMappingURL=repository.js.map