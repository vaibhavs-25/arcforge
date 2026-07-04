// ---------------------------------------------------------------------------
// Version repository — data access layer for the `capability_versions` table.
// Requirements: 3.1, 3.3, 3.4, 3.8
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Repository functions
// ---------------------------------------------------------------------------
/**
 * Create a new version for a capability.
 * Assigns the next sequential version number automatically.
 *
 * Requirement 3.1: sequential integer version numbering
 */
export async function createVersion(sql, input) {
    // Determine the next version number in a single atomic operation.
    // Uses a subquery to find max existing version_number for this capability.
    const rows = await sql `
    INSERT INTO capability_versions (
      capability_id,
      version_number,
      input_schema,
      output_schema,
      invocation_method,
      changelog,
      maintenance_status
    ) VALUES (
      ${input.capabilityId},
      COALESCE(
        (SELECT MAX(version_number) FROM capability_versions WHERE capability_id = ${input.capabilityId}),
        0
      ) + 1,
      ${JSON.stringify(input.inputSchema)}::jsonb,
      ${JSON.stringify(input.outputSchema)}::jsonb,
      ${JSON.stringify(input.invocationMethod)}::jsonb,
      ${input.changelog ?? null},
      'active'
    )
    RETURNING *
  `;
    const version = rows[0];
    // Update the capability's current_version to the newly created version number
    await sql `
    UPDATE capabilities
    SET current_version = ${version.version_number}, updated_at = NOW()
    WHERE id = ${input.capabilityId}
  `;
    return version;
}
/**
 * Retrieve a specific version of a capability.
 *
 * Requirement 3.5: return specific active version
 */
export async function getVersion(sql, capabilityId, versionNumber) {
    const rows = await sql `
    SELECT * FROM capability_versions
    WHERE capability_id = ${capabilityId} AND version_number = ${versionNumber}
  `;
    return rows[0];
}
/**
 * List all versions of a capability, ordered by version number descending.
 */
export async function listVersions(sql, capabilityId) {
    return sql `
    SELECT * FROM capability_versions
    WHERE capability_id = ${capabilityId}
    ORDER BY version_number DESC
  `;
}
/**
 * Get the latest version with status 'active'.
 *
 * Requirement 3.4: unversioned requests return latest active version
 */
export async function getLatestActiveVersion(sql, capabilityId) {
    const rows = await sql `
    SELECT * FROM capability_versions
    WHERE capability_id = ${capabilityId} AND maintenance_status = 'active'
    ORDER BY version_number DESC
    LIMIT 1
  `;
    return rows[0];
}
/**
 * Deprecate a version — sets maintenance_status to 'deprecated'.
 *
 * Requirement 3.8: mark deprecated and remove as default for new consumers
 */
export async function deprecateVersion(sql, capabilityId, versionNumber) {
    const rows = await sql `
    UPDATE capability_versions
    SET maintenance_status = 'deprecated'
    WHERE capability_id = ${capabilityId} AND version_number = ${versionNumber}
    RETURNING *
  `;
    if (rows.length === 0)
        return undefined;
    // If the deprecated version was the current version, update to the latest active
    const latestActive = await getLatestActiveVersion(sql, capabilityId);
    if (latestActive) {
        await sql `
      UPDATE capabilities
      SET current_version = ${latestActive.version_number}, updated_at = NOW()
      WHERE id = ${capabilityId}
    `;
    }
    return rows[0];
}
/**
 * Get all available version numbers for a capability.
 * Used when returning a 404 with the list of available versions.
 *
 * Requirement 3.7
 */
export async function getAvailableVersionNumbers(sql, capabilityId) {
    const rows = await sql `
    SELECT version_number FROM capability_versions
    WHERE capability_id = ${capabilityId}
    ORDER BY version_number ASC
  `;
    return rows.map((r) => r.version_number);
}
//# sourceMappingURL=versionRepository.js.map