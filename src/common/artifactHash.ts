// ---------------------------------------------------------------------------
// Artifact hashing — binds an approval to the EXACT tool it was granted for.
//
// The gap this closes (raised by the community): a tool can be approved, then
// re-registered under the same name with different semantics (a new endpoint,
// a wider credential scope, a changed body). Per-call policy checks still pass,
// so a "safe" tool that was reviewed can silently become a different tool. This
// is a time-of-check / time-of-use (TOCTOU) problem.
//
// Fix: hash the security-relevant parts of the tool's definition. An approval
// stores this hash; at invocation we recompute it and compare. If the tool
// changed, the hash changes, the approval no longer matches, and we fail closed.
// ---------------------------------------------------------------------------

import { createHash } from 'node:crypto';

/**
 * The parts of a capability that define what it can actually do. A change to
 * any of these must invalidate a prior approval.
 */
export interface ArtifactHashInput {
  /** How the tool reaches the outside world: method, baseUrl, path, body shape. */
  invocationMethod: Record<string, unknown>;
  /** The tool's input schema (what arguments it accepts). */
  inputSchema: Record<string, unknown>;
  /** Optional: the credential scope the tool is allowed to use. */
  credentialScope?: string | null;
  /** Optional: hostnames the tool is allowed to reach. */
  allowedDomains?: string[] | null;
}

/**
 * Deterministically serialize a value with object keys sorted, so that two
 * semantically-identical artifacts always produce the same string (and hash)
 * regardless of key order.
 */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(',')}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  const entries = keys.map(
    (k) => `${JSON.stringify(k)}:${canonicalize((value as Record<string, unknown>)[k])}`,
  );
  return `{${entries.join(',')}}`;
}

/**
 * Compute the artifact hash for a capability. Stable across key ordering,
 * sensitive to any change in endpoint, body shape, input schema, credential
 * scope, or allowed domains.
 */
export function computeArtifactHash(input: ArtifactHashInput): string {
  const canonical = canonicalize({
    invocationMethod: input.invocationMethod ?? {},
    inputSchema: input.inputSchema ?? {},
    credentialScope: input.credentialScope ?? null,
    allowedDomains: input.allowedDomains ? [...input.allowedDomains].sort() : null,
  });
  return createHash('sha256').update(canonical).digest('hex');
}
