import { z } from 'zod';
import type { ErrorDetail } from './errors.js';
/**
 * Zod schema for capability names.
 * Enforces: 1–128 chars, starts with alphanumeric, contains only [a-zA-Z0-9_-].
 */
export declare const capabilityNameSchema: z.ZodString;
/**
 * Zod schema for capability descriptions.
 * Enforces: 1–1024 chars.
 */
export declare const capabilityDescriptionSchema: z.ZodString;
/**
 * Validates a capability name.
 *
 * @param name  - The value to validate (typed as `unknown` so callers can pass raw request fields).
 * @param field - The field path used in error details (default: `'name'`).
 * @returns     An array of `ErrorDetail` objects; empty array means the value is valid.
 *
 * Validates: Requirements 14.3, 14.4, 14.6
 */
export declare function validateCapabilityName(name: unknown, field?: string): ErrorDetail[];
/**
 * Validates a capability description.
 *
 * @param description - The value to validate (typed as `unknown`).
 * @param field       - The field path used in error details (default: `'description'`).
 * @returns           An array of `ErrorDetail` objects; empty array means the value is valid.
 *
 * Validates: Requirements 14.3, 14.4, 14.6
 */
export declare function validateCapabilityDescription(description: unknown, field?: string): ErrorDetail[];
//# sourceMappingURL=validators.d.ts.map