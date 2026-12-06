// ---------------------------------------------------------------------------
// FactSource registry — maps a `lookup` id to a FactSource instance.
//
// The registry is injected into the FactResolver. It is intentionally a thin
// holder: it does NOT import any adapter, so the core stays free of vendor
// code. The composition layer (startup wiring, or a test) decides which adapter
// backs each lookup id and hands the registry to the resolver.
// ---------------------------------------------------------------------------

import type { FactSource } from './factSource.js';

export interface FactSourceRegistry {
  /** Return the FactSource registered for a lookup id, or undefined. */
  get(lookup: string): FactSource | undefined;
  /** True when a source is registered for the lookup id. */
  has(lookup: string): boolean;
}

/** A Map-backed registry. */
export class MapFactSourceRegistry implements FactSourceRegistry {
  private readonly sources: Map<string, FactSource>;

  constructor(sources?: Map<string, FactSource> | Record<string, FactSource>) {
    if (sources instanceof Map) {
      this.sources = new Map(sources);
    } else if (sources) {
      this.sources = new Map(Object.entries(sources));
    } else {
      this.sources = new Map();
    }
  }

  /** Register (or replace) the source for a lookup id. Returns `this`. */
  register(lookup: string, source: FactSource): this {
    this.sources.set(lookup, source);
    return this;
  }

  get(lookup: string): FactSource | undefined {
    return this.sources.get(lookup);
  }

  has(lookup: string): boolean {
    return this.sources.has(lookup);
  }
}

/** Convenience constructor from a plain object of lookup id -> FactSource. */
export function createFactSourceRegistry(
  sources: Record<string, FactSource>,
): MapFactSourceRegistry {
  return new MapFactSourceRegistry(sources);
}
