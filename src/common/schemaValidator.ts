// ---------------------------------------------------------------------------
// Schema validation — validates request bodies and JSON Schema documents.
// Requirements: 14.1, 14.2, 1.6
// ---------------------------------------------------------------------------

import { z, type ZodSchema, type ZodError } from 'zod';
import Ajv from 'ajv';
import type { ErrorDetail } from './errors.js';
import { CapabilityConstraints } from './constants.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MAX_VALIDATION_ERRORS = 20;

// Singleton Ajv instance for JSON Schema meta-validation
let _ajv: Ajv | null = null;

function getAjv(): Ajv {
  if (!_ajv) {
    _ajv = new Ajv({ allErrors: true, strict: false });
  }
  return _ajv;
}

// ---------------------------------------------------------------------------
// Request body validation (Zod-based)
// ---------------------------------------------------------------------------

/**
 * Validate a raw request body against a Zod schema.
 * Returns up to 20 validation errors with field path and violation description.
 *
 * Requirements: 14.1, 14.2
 *
 * @param body   - The raw parsed JSON body.
 * @param schema - A Zod schema to validate against.
 * @returns An object with `success: true` and `data` if valid, or
 *          `success: false` and `errors` (ErrorDetail[]) if invalid.
 */
export function validateRequestBody<T>(
  body: unknown,
  schema: ZodSchema<T>,
): { success: true; data: T } | { success: false; errors: ErrorDetail[] } {
  const result = schema.safeParse(body);

  if (result.success) {
    return { success: true, data: result.data };
  }

  const errors = zodErrorToDetails(result.error);
  return { success: false, errors };
}

/**
 * Convert a ZodError into an array of ErrorDetail objects.
 * Limits output to MAX_VALIDATION_ERRORS entries.
 *
 * Uses Zod's flatten() for clean field-level error formatting.
 */
function zodErrorToDetails(error: ZodError): ErrorDetail[] {
  const details: ErrorDetail[] = [];

  for (const issue of error.issues) {
    if (details.length >= MAX_VALIDATION_ERRORS) break;

    const field = issue.path.length > 0 ? issue.path.join('.') : '(root)';
    details.push({
      field,
      message: issue.message,
    });
  }

  return details;
}

// ---------------------------------------------------------------------------
// JSON Schema meta-validation (Ajv-based)
// ---------------------------------------------------------------------------

/**
 * Validate that a given value is a valid JSON Schema document.
 * Also checks that the serialized size does not exceed 1 MB.
 *
 * Requirement 1.6: schema must be valid JSON Schema and ≤ 1 MB
 *
 * @param schema    - The JSON Schema document to validate.
 * @param fieldName - Field name for error reporting (e.g. 'inputSchema').
 * @returns An array of ErrorDetail objects; empty array means valid.
 */
export function validateJsonSchema(
  schema: unknown,
  fieldName: string,
): ErrorDetail[] {
  const errors: ErrorDetail[] = [];

  // Check type
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) {
    errors.push({
      field: fieldName,
      message: 'Must be a valid JSON Schema object',
    });
    return errors;
  }

  // Check size (1 MB limit)
  const serialized = JSON.stringify(schema);
  if (serialized.length > CapabilityConstraints.SCHEMA_MAX_BYTES) {
    errors.push({
      field: fieldName,
      message: `Schema exceeds maximum size of ${CapabilityConstraints.SCHEMA_MAX_BYTES} bytes`,
    });
    return errors;
  }

  // Validate as JSON Schema using Ajv meta-schema validation
  const ajv = getAjv();
  try {
    // ajv.compile will throw if the schema is not a valid JSON Schema
    ajv.compile(schema as Record<string, unknown>);
  } catch (err) {
    errors.push({
      field: fieldName,
      message: `Invalid JSON Schema: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  return errors;
}

// ---------------------------------------------------------------------------
// Convenience: combined body + schema validation
// ---------------------------------------------------------------------------

/**
 * Validate both a Zod request body and any JSON Schema fields within it.
 * This is a convenience wrapper used by Lambda handlers.
 *
 * @param body       - Raw parsed JSON body.
 * @param zodSchema  - Zod schema for structural validation.
 * @param schemaFields - Map of field names to their values for JSON Schema
 *                       meta-validation (e.g. { inputSchema: body.inputSchema }).
 * @returns Combined result with all errors from both validation stages.
 */
export function validateRequestWithSchemas<T>(
  body: unknown,
  zodSchema: ZodSchema<T>,
  schemaFields: Record<string, unknown>,
): { success: true; data: T } | { success: false; errors: ErrorDetail[] } {
  // Stage 1: Zod structural validation
  const zodResult = validateRequestBody(body, zodSchema);
  if (!zodResult.success) {
    return zodResult;
  }

  // Stage 2: JSON Schema meta-validation for schema fields
  const schemaErrors: ErrorDetail[] = [];
  for (const [fieldName, schemaValue] of Object.entries(schemaFields)) {
    if (schemaValue !== undefined) {
      schemaErrors.push(...validateJsonSchema(schemaValue, fieldName));
    }
  }

  if (schemaErrors.length > 0) {
    return { success: false, errors: schemaErrors.slice(0, MAX_VALIDATION_ERRORS) };
  }

  return { success: true, data: zodResult.data };
}

// ---------------------------------------------------------------------------
// Re-export Zod for convenience (handlers import from here instead of 'zod')
// ---------------------------------------------------------------------------

export { z };
