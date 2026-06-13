import { z, type ZodSchema } from 'zod';
import type { ErrorDetail } from './errors.js';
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
export declare function validateRequestBody<T>(body: unknown, schema: ZodSchema<T>): {
    success: true;
    data: T;
} | {
    success: false;
    errors: ErrorDetail[];
};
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
export declare function validateJsonSchema(schema: unknown, fieldName: string): ErrorDetail[];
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
export declare function validateRequestWithSchemas<T>(body: unknown, zodSchema: ZodSchema<T>, schemaFields: Record<string, unknown>): {
    success: true;
    data: T;
} | {
    success: false;
    errors: ErrorDetail[];
};
export { z };
//# sourceMappingURL=schemaValidator.d.ts.map