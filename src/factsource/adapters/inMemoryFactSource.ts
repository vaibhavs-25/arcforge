// ---------------------------------------------------------------------------
// InMemoryFactSource — a real in-memory FactSource adapter.
//
// It implements the generic port over an in-process map of key -> facts, so a
// static or config-defined system of truth (a seeded data set, a fixture loaded
// at startup, a small reference table) can back a lookup id without any network.
// It is a first-class adapter usable in demos and tests alike, not a test-only
// stub.
//
// Two optional knobs let it stand in for a flaky remote source so the resolver's
// retry/deadline behavior can be exercised without a network:
//   - delayMs: respond after a delay (to trip the resolver's deadline).
//   - script:  a queue of per-call outcomes applied BEFORE the map lookup, so a
//              caller can stage "transient, transient, then success" or a
//              definitive not-found.
// ---------------------------------------------------------------------------

import {
  type FactSource,
  type Facts,
  type FactLookupResult,
  type ResourceRef,
  TransientFactError,
} from '../factSource.js';

export interface InMemoryFactSourceOptions {
  /** Artificial latency before responding (ms). */
  delayMs?: number;
  /**
   * Outcomes applied on successive calls before the map lookup:
   *   'transient' -> throw a TransientFactError (retryable).
   *   'notfound'  -> return a definitive `unknown` (NOT retryable).
   * Once the script is exhausted, calls fall through to the data map.
   */
  script?: Array<'transient' | 'notfound'>;
}

export class InMemoryFactSource implements FactSource {
  private readonly data: Map<string, Facts>;
  private readonly opts: InMemoryFactSourceOptions;
  private calls = 0;

  constructor(
    data?: Record<string | number, Facts> | Map<string, Facts>,
    opts: InMemoryFactSourceOptions = {},
  ) {
    if (data instanceof Map) {
      this.data = new Map(data);
    } else if (data) {
      this.data = new Map(Object.entries(data).map(([k, v]) => [String(k), v]));
    } else {
      this.data = new Map();
    }
    this.opts = opts;
  }

  /** Number of times resolve() has been invoked (for retry/cache assertions). */
  get callCount(): number {
    return this.calls;
  }

  /** Add or replace the facts for a key. Returns `this` for chaining. */
  set(key: string | number, facts: Facts): this {
    this.data.set(String(key), facts);
    return this;
  }

  async resolve(ref: ResourceRef): Promise<FactLookupResult> {
    const n = this.calls;
    this.calls += 1;

    if (this.opts.delayMs && this.opts.delayMs > 0) {
      await new Promise((r) => setTimeout(r, this.opts.delayMs));
    }

    const scripted = this.opts.script?.[n];
    if (scripted === 'transient') {
      throw new TransientFactError(`in-memory transient failure on call ${n + 1}`);
    }
    if (scripted === 'notfound') {
      return {
        kind: 'unknown',
        reason: `definitive not-found for key '${String(ref.key)}'`,
        cause: 'not_found',
      };
    }

    const facts = this.data.get(String(ref.key));
    if (!facts) {
      // The source answered; the key is simply absent — a DEFINITIVE not-found.
      return {
        kind: 'unknown',
        reason: `no facts for key '${String(ref.key)}'`,
        cause: 'not_found',
      };
    }
    return { kind: 'facts', facts };
  }
}
