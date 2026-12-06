// ---------------------------------------------------------------------------
// FactResolver — resolves a set of named fact lookups for one request.
//
// Responsibilities:
//   - For each FactLookup, read its record key from the request params (by
//     keyField) and resolve it through the FactSource registered for its
//     `lookup` id, producing a FactSet keyed by alias.
//   - Short-TTL cache so repeated lookups within one window hit memory, not the
//     source.
//   - Bounded retry on TRANSIENT failures only (network error, timeout, HTTP
//     5xx/429 surfaced as a TransientFactError/abort), with backoff, bounded by
//     BOTH maxRetries and an overall deadline. Reads are idempotent, so retry
//     is safe. A DEFINITIVE not-found / 4xx (returned as `unknown`) is NOT
//     retried. A timeout or exhausted retries yields `unknown`.
//
// Fail-closed posture: anything the resolver cannot turn into facts becomes
// `unknown`, never a silent pass. The rule layer decides what `unknown` means.
// ---------------------------------------------------------------------------

import {
  type FactLookup,
  type FactLookupResult,
  type ResourceRef,
  FactTimeoutError,
  isTransientFailure,
} from './factSource.js';
import type { FactSourceRegistry } from './registry.js';

/** The resolved facts for one request, keyed by alias. */
export type FactSet = Record<string, FactLookupResult>;

/**
 * The resolving capability the fact-verification stage depends on. The stage is
 * typed against THIS interface (not the concrete class) so the core can be
 * composed with any resolver — the real {@link FactResolver}, or a test double —
 * without importing the concrete implementation.
 */
export interface FactResolving {
  resolve(factLookups: FactLookup[], params: Record<string, unknown>): Promise<FactSet>;
}

export interface FactResolverOptions {
  /** How long a cached result stays fresh. Default 5000ms. */
  cacheTtlMs?: number;
  /** Overall deadline for a single resolve() call. Default 2000ms. */
  timeoutMs?: number;
  /** Max RETRIES (not counting the first attempt) for transient failures. Default 2. */
  maxRetries?: number;
  /** Base backoff between retries (grows linearly with the attempt). Default 50ms. */
  backoffMs?: number;
}

interface CacheEntry {
  result: FactLookupResult;
  expiresAt: number;
}

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

export class FactResolver implements FactResolving {
  private readonly registry: FactSourceRegistry;
  private readonly cacheTtlMs: number;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly backoffMs: number;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(registry: FactSourceRegistry, opts: FactResolverOptions = {}) {
    this.registry = registry;
    this.cacheTtlMs = opts.cacheTtlMs ?? 5000;
    this.timeoutMs = opts.timeoutMs ?? 2000;
    this.maxRetries = opts.maxRetries ?? 2;
    this.backoffMs = opts.backoffMs ?? 50;
  }

  /**
   * Resolve every named lookup against the request params. Each alias resolves
   * independently; a failure of one never fails the whole set (it becomes
   * `unknown`). All lookups and their retries share ONE overall deadline.
   */
  async resolve(
    factLookups: FactLookup[],
    params: Record<string, unknown>,
  ): Promise<FactSet> {
    const deadline = Date.now() + this.timeoutMs;
    const out: FactSet = {};

    const entries = await Promise.all(
      factLookups.map(async (lk) => {
        const result = await this.resolveLookup(lk, params, deadline);
        return [lk.alias, result] as const;
      }),
    );
    for (const [alias, result] of entries) {
      out[alias] = result;
    }
    return out;
  }

  private async resolveLookup(
    lookup: FactLookup,
    params: Record<string, unknown>,
    deadline: number,
  ): Promise<FactLookupResult> {
    const key = getPath(params, lookup.keyField);
    if (key === undefined || key === null || key === '') {
      return { kind: 'unknown', reason: `key field '${lookup.keyField}' not present in request` };
    }
    if (typeof key !== 'string' && typeof key !== 'number') {
      return { kind: 'unknown', reason: `key field '${lookup.keyField}' is not a scalar key` };
    }

    const source = this.registry.get(lookup.lookup);
    if (!source) {
      return { kind: 'unknown', reason: `no fact source registered for lookup '${lookup.lookup}'` };
    }

    const cacheKey = `${lookup.lookup}:${String(key)}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }

    const ref: ResourceRef = { lookup: lookup.lookup, key };
    const result = await this.resolveWithRetry(source, ref, deadline);

    // Cache only resolved facts. `unknown` is never cached, so a transient
    // failure cannot poison the cache and a later retry gets a fresh chance.
    if (result.kind === 'facts') {
      this.cache.set(cacheKey, { result, expiresAt: Date.now() + this.cacheTtlMs });
    }
    return result;
  }

  private async resolveWithRetry(
    source: { resolve(ref: ResourceRef): Promise<FactLookupResult> },
    ref: ResourceRef,
    deadline: number,
  ): Promise<FactLookupResult> {
    let attempt = 0;
    for (;;) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        // The source could not be reached within the deadline — unavailable.
        return { kind: 'unknown', reason: 'fact lookup deadline exceeded', cause: 'unavailable' };
      }
      try {
        const result = await this.withDeadline(source.resolve(ref), remaining);
        // A `facts` result is success; an `unknown` result is a DEFINITIVE
        // not-found / 4xx — do NOT retry it (that is the adapter's final word).
        // The adapter owns the `cause` on its `unknown` (e.g. 'not_found'); pass
        // it through untouched.
        return result;
      } catch (err) {
        const transient = isTransientFailure(err);
        const canRetry = transient && attempt < this.maxRetries && Date.now() < deadline;
        if (!canRetry) {
          const reason = transient
            ? `fact lookup failed after ${attempt + 1} attempt(s): ${errMsg(err)}`
            : `fact lookup error: ${errMsg(err)}`;
          // A transient failure that exhausted its retries, or an unexpected
          // thrown error — either way the source could not be reached, so this
          // is unavailable (not a definitive not-found).
          return { kind: 'unknown', reason, cause: 'unavailable' };
        }
        attempt += 1;
        // Linear backoff, but never sleep past the deadline.
        const wait = Math.min(this.backoffMs * attempt, Math.max(0, deadline - Date.now()));
        await delay(wait);
      }
    }
  }

  /** Race a lookup against the remaining deadline; a timeout is transient. */
  private withDeadline(
    p: Promise<FactLookupResult>,
    ms: number,
  ): Promise<FactLookupResult> {
    return new Promise<FactLookupResult>((resolve, reject) => {
      const timer = setTimeout(() => reject(new FactTimeoutError()), ms);
      p.then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          clearTimeout(timer);
          reject(e);
        },
      );
    });
  }
}

/** Resolve a dot-path within an object; undefined when any segment is absent. */
function getPath(obj: Record<string, unknown>, path: string): unknown {
  let current: unknown = obj;
  for (const part of path.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
