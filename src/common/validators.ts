import { z } from 'zod';
import { CapabilityConstraints } from './constants.js';
import type { ErrorDetail } from './errors.js';

// ---------------------------------------------------------------------------
// Reusable Zod schemas (consumed by handler-level Zod schemas)
// ---------------------------------------------------------------------------

/**
 * Zod schema for capability names.
 * Enforces: 1–128 chars, starts with alphanumeric, contains only [a-zA-Z0-9_-].
 */
export const capabilityNameSchema: z.ZodString = z
  .string()
  .min(1, 'Name must be at least 1 character')
  .max(
    CapabilityConstraints.NAME_MAX_LENGTH,
    `Name must be at most ${CapabilityConstraints.NAME_MAX_LENGTH} characters`,
  )
  .regex(
    CapabilityConstraints.NAME_REGEX,
    'Name must start with an alphanumeric character and contain only letters, digits, hyphens, and underscores',
  );

/**
 * Zod schema for capability descriptions.
 * Enforces: 1–1024 chars.
 */
export const capabilityDescriptionSchema: z.ZodString = z
  .string()
  .min(
    CapabilityConstraints.DESCRIPTION_MIN_LENGTH,
    `Description must be at least ${CapabilityConstraints.DESCRIPTION_MIN_LENGTH} character`,
  )
  .max(
    CapabilityConstraints.DESCRIPTION_MAX_LENGTH,
    `Description must be at most ${CapabilityConstraints.DESCRIPTION_MAX_LENGTH} characters`,
  );

// ---------------------------------------------------------------------------
// Imperative validators — return ErrorDetail[] for 400 responses
// ---------------------------------------------------------------------------

/**
 * Validates a capability name.
 *
 * @param name  - The value to validate (typed as `unknown` so callers can pass raw request fields).
 * @param field - The field path used in error details (default: `'name'`).
 * @returns     An array of `ErrorDetail` objects; empty array means the value is valid.
 *
 * Validates: Requirements 14.3, 14.4, 14.6
 */
export function validateCapabilityName(name: unknown, field = 'name'): ErrorDetail[] {
  if (typeof name !== 'string') {
    return [{ field, message: 'Name must be a string' }];
  }

  const result = capabilityNameSchema.safeParse(name);
  if (result.success) return [];

  return result.error.issues.map((issue) => ({
    field,
    message: issue.message,
  }));
}

/**
 * Validates a capability description.
 *
 * @param description - The value to validate (typed as `unknown`).
 * @param field       - The field path used in error details (default: `'description'`).
 * @returns           An array of `ErrorDetail` objects; empty array means the value is valid.
 *
 * Validates: Requirements 14.3, 14.4, 14.6
 */
export function validateCapabilityDescription(
  description: unknown,
  field = 'description',
): ErrorDetail[] {
  if (typeof description !== 'string') {
    return [{ field, message: 'Description must be a string' }];
  }

  const result = capabilityDescriptionSchema.safeParse(description);
  if (result.success) return [];

  return result.error.issues.map((issue) => ({
    field,
    message: issue.message,
  }));
}
