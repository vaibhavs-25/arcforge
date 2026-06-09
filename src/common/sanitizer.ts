// ---------------------------------------------------------------------------
// Input sanitization — detects dangerous content in user-supplied strings.
// Validates: Requirement 14.5
// ---------------------------------------------------------------------------

export interface SanitizationResult {
  safe: boolean;
  field?: string;
  reason?: string;
}

/**
 * Ordered list of dangerous patterns with human-readable descriptions.
 * The first match wins and is returned as the violation reason.
 */
const DANGEROUS_PATTERNS: Array<{ pattern: RegExp; description: string }> = [
  {
    pattern: /<script/i,
    description: 'Script tag injection detected',
  },
  {
    pattern: /javascript:/i,
    description: 'JavaScript protocol injection detected',
  },
  {
    pattern: /on\w+\s*=/i,
    description: 'Event handler injection detected',
  },
  {
    pattern: /\b(DROP\s+TABLE|DELETE\s+FROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|UNION\s+SELECT)\b/i,
    description: 'SQL injection keyword detected',
  },
  {
    pattern: /\b(rm\s+-rf|sudo\s+|chmod\s+|chown\s+)/i,
    description: 'OS command injection detected',
  },
  {
    pattern: /\$\(/,
    description: 'Command substitution detected',
  },
  {
    // Matches backtick pairs: `...`
    // eslint-disable-next-line no-useless-escape
    pattern: /`[^`]*`/,
    description: 'Backtick command execution detected',
  },
  {
    pattern: /\|\s*(sh|bash|zsh|cmd)\b/i,
    description: 'Pipe-to-shell injection detected',
  },
];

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
export function sanitizeString(value: string, fieldName: string): SanitizationResult {
  for (const { pattern, description } of DANGEROUS_PATTERNS) {
    if (pattern.test(value)) {
      return { safe: false, field: fieldName, reason: description };
    }
  }
  return { safe: true };
}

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
export function sanitizeObject(obj: Record<string, unknown>): SanitizationResult {
  return walkValue(obj, '');
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function walkValue(value: unknown, path: string): SanitizationResult {
  if (typeof value === 'string') {
    return sanitizeString(value, path);
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const childPath = path ? `${path}.${i}` : String(i);
      const result = walkValue(value[i] as unknown, childPath);
      if (!result.safe) return result;
    }
    return { safe: true };
  }

  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      const childPath = path ? `${path}.${key}` : key;
      const result = walkValue(record[key], childPath);
      if (!result.safe) return result;
    }
    return { safe: true };
  }

  // Primitive non-string values (number, boolean, null, undefined) are safe.
  return { safe: true };
}
