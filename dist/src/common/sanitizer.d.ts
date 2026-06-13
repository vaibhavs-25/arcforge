export interface SanitizationResult {
    safe: boolean;
    field?: string;
    reason?: string;
}
/**
 * Checks a single string value for dangerous patterns.
 *
 * @param value     - The string to inspect.
 * @param fieldName - Field name used in the returned violation (for error reporting).
 * @returns `{ safe: true }` if no patterns matched, otherwise
 *          `{ safe: false, field: fieldName, reason: '<description>' }`.
 *
 * Validates: Requirement 14.5
 */
export declare function sanitizeString(value: string, fieldName: string): SanitizationResult;
/**
 * Recursively walks all string values in a plain object and checks each one
 * for dangerous patterns. Returns the first violation found.
 *
 * Nested objects and arrays are traversed depth-first.  Non-string leaf values
 * are skipped.  The field path is built using dot notation
 * (e.g. `"metadata.tags.0"`).
 *
 * @param obj - A plain `Record<string, unknown>` (may contain nested objects/arrays).
 * @returns `{ safe: true }` when no violations were found, otherwise the first
 *          `SanitizationResult` with `safe: false`.
 *
 * Validates: Requirement 14.5
 */
export declare function sanitizeObject(obj: Record<string, unknown>): SanitizationResult;
//# sourceMappingURL=sanitizer.d.ts.map