// ---------------------------------------------------------------------------
// Request normalization — check what will actually be sent, not raw input.
//
// The gap this closes (raised by the community): if policy is evaluated against
// the raw agent-supplied parameters, an agent can craft input that passes the
// check but means something different once it is coerced/serialized for the real
// call (numeric-looking strings, stray whitespace, null padding). Policy should
// run on the canonical form that the proxy will actually forward.
//
// normalizeParameters produces one canonical object that is used for BOTH the
// policy check and the outbound request, so check and use can never diverge.
// ---------------------------------------------------------------------------

/**
 * Canonicalize invocation parameters: trim strings, coerce purely-numeric
 * strings to numbers, and drop null/undefined. Deep, order-preserving, and
 * pure (returns a new object, never mutates the input).
 */
export function normalizeParameters(
  params: Record<string, unknown>,
): Record<string, unknown> {
  return normalizeValue(params) as Record<string, unknown>;
}

function normalizeValue(value: unknown): unknown {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    // Coerce a purely-numeric string ("600", " 42 ") to a number so a numeric
    // guardrail (amount > 500) cannot be evaded by sending the value as text.
    if (trimmed !== '' && /^-?\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n)) return n;
    }
    return trimmed;
  }
  if (Array.isArray(value)) {
    return value.map(normalizeValue).filter((v) => v !== undefined && v !== null);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const nv = normalizeValue(v);
      if (nv !== undefined && nv !== null) out[k] = nv;
    }
    return out;
  }
  return value;
}
