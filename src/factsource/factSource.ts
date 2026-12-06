// ---------------------------------------------------------------------------
// FactSource PORT — the generic boundary between the gateway core and a
// customer's system of truth (server-held facts, claims v2 item 5).
//
// The core verifies a request against facts the CUSTOMER controls (e.g. "is
// this order refundable, and for how much?") rather than trusting only the
// self-consistency of the agent's request. A FactSource is any adapter that can
// answer "what are the facts about this resource?" for one kind of resource.
//
// This module is deliberately vendor-neutral: it uses ONLY the generic types
// below. No HTTP, SQL, or vendor types leak across this port, so the core never
// imports an adapter and an adapter can be swapped without touching the core.
// ---------------------------------------------------------------------------

/** A scalar fact value. */
export type FactScalar = string | number | boolean;

/** The facts known about a single resource: generic, named attributes. */
export type Facts = Record<string, FactScalar | Array<FactScalar>>;

/**
 * A reference to one resource in a system of truth: WHICH collection to look in
 * (`lookup`) and WHICH record (`key`). Both are generic — the adapter decides
 * how to turn them into an HTTP path, a SQL query, a map read, etc.
 */
export interface ResourceRef {
  /** The lookup id — selects which FactSource/adapter resolves this ref. */
  lookup: string;
  /** The record key within that lookup (an id, a number, etc.). */
  key: string | number;
}

/**
 * The outcome of a lookup.
 *  - facts:   the resource was found; `facts` carries its known attributes.
 *  - unknown: the resource could not be resolved to facts. This covers a
 *             DEFINITIVE not-found as well as a lookup that could not complete
 *             (timeout, exhausted retries). "unknown is not match": a check that
 *             depends on an unknown fact never silently passes. The optional
 *             `cause` distinguishes a definitive not-found (`'not_found'`) from a
 *             source that could not be reached (`'unavailable'`), so the stage
 *             can report a source outage distinctly.
 */
export type FactLookupResult =
  | { kind: 'facts'; facts: Facts }
  | { kind: 'unknown'; reason?: string; cause?: 'not_found' | 'unavailable' };

/**
 * The port. An adapter resolves a generic ResourceRef to a generic
 * FactLookupResult. It must map a DEFINITIVE not-found (e.g. HTTP 404) to
 * `unknown`, and should throw a {@link TransientFactError} for a retryable
 * failure (network error, timeout, HTTP 5xx/429) so the resolver can retry it.
 */
export interface FactSource {
  resolve(ref: ResourceRef): Promise<FactLookupResult>;
}

/**
 * A declared fact lookup within a FactRule: bind a `lookup` id to an `alias`
 * (how checks refer to its facts) and name the request field that holds the
 * record key. Kept here so both the resolver and the rule layer share one type
 * without a cross-import.
 */
export interface FactLookup {
  /** The alias checks use to reference these facts, e.g. "order". */
  alias: string;
  /** The lookup id — selects the FactSource in the registry. */
  lookup: string;
  /** Dot-path into the request params that holds the record key. */
  keyField: string;
}

/**
 * A retryable failure signaled by an adapter. The resolver retries ONLY errors
 * it can classify as transient (this error, or a timeout/abort); any other
 * thrown error, and a definitive not-found returned as `unknown`, is NOT
 * retried. Reads are idempotent, so retrying a transient failure is safe.
 */
export class TransientFactError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TransientFactError';
  }
}

/** A lookup that did not complete within its deadline. Treated as transient. */
export class FactTimeoutError extends TransientFactError {
  constructor(message = 'fact lookup timed out') {
    super(message);
    this.name = 'FactTimeoutError';
  }
}

/**
 * Classify a thrown value as transient (safe to retry). True for a
 * TransientFactError/FactTimeoutError or a fetch AbortError; false otherwise, so
 * an unexpected error fails closed to `unknown` without being retried.
 */
export function isTransientFailure(err: unknown): boolean {
  if (err instanceof TransientFactError) return true;
  if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) return true;
  return false;
}
