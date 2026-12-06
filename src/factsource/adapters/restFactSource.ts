// ---------------------------------------------------------------------------
// RestFactSource — a GENERIC REST adapter implementing the FactSource port.
//
// Config holds a base URL, an optional auth header, a path template with a
// `{key}` placeholder, and a field-mapping from the JSON response to generic
// fact names. It performs ONE idempotent read and maps the HTTP outcome to the
// generic result:
//   - 2xx                 -> { facts } (projected via fieldMapping).
//   - 404 (and any status
//     listed as not-found) -> { unknown } (DEFINITIVE; the resolver will NOT retry).
//   - other 4xx            -> { unknown } (client error; not retryable).
//   - 429 / 5xx            -> throw TransientFactError (the resolver retries).
//   - network error / abort-> throw TransientFactError / AbortError (retried).
//
// No vendor specifics live here: the mapping is data, supplied per lookup.
// ---------------------------------------------------------------------------

import {
  type FactSource,
  type Facts,
  type FactScalar,
  type FactLookupResult,
  type ResourceRef,
  TransientFactError,
} from '../factSource.js';

export interface RestFactSourceConfig {
  /** Base URL, e.g. "https://erp.example.com". */
  baseUrl: string;
  /**
   * Path template with a `{key}` placeholder, e.g. "/orders/{key}". The key is
   * URL-encoded before substitution.
   */
  pathTemplate: string;
  /** HTTP method (reads only). Default GET. */
  method?: 'GET' | 'POST';
  /** Optional auth: a header name + value injected on every request. */
  auth?: { header: string; value: string };
  /** Extra static headers. */
  headers?: Record<string, string>;
  /**
   * Map generic fact name -> dot-path into the JSON response body. Example:
   * { refundable_amount: "amounts.refundable", status: "state" }. When omitted,
   * a flat object response is used as the facts directly.
   */
  fieldMapping?: Record<string, string>;
  /** HTTP statuses that mean a DEFINITIVE not-found. Default [404]. */
  notFoundStatuses?: number[];
  /** Per-request timeout (ms). Default 2000. */
  timeoutMs?: number;
  /** Injected fetch (for tests). Defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

export class RestFactSource implements FactSource {
  private readonly cfg: Required<Pick<RestFactSourceConfig, 'baseUrl' | 'pathTemplate'>> &
    RestFactSourceConfig;
  private readonly notFound: Set<number>;
  private readonly doFetch: typeof fetch;

  constructor(cfg: RestFactSourceConfig) {
    this.cfg = { method: 'GET', timeoutMs: 2000, ...cfg };
    this.notFound = new Set(cfg.notFoundStatuses ?? [404]);
    this.doFetch = cfg.fetchImpl ?? globalThis.fetch;
  }

  async resolve(ref: ResourceRef): Promise<FactLookupResult> {
    const url =
      this.cfg.baseUrl.replace(/\/$/, '') +
      this.cfg.pathTemplate.replace('{key}', encodeURIComponent(String(ref.key)));

    const headers: Record<string, string> = { Accept: 'application/json', ...(this.cfg.headers ?? {}) };
    if (this.cfg.auth) {
      headers[this.cfg.auth.header] = this.cfg.auth.value;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs);
    let res: Response;
    try {
      res = await this.doFetch(url, {
        method: this.cfg.method,
        headers,
        signal: controller.signal,
      });
    } catch (err) {
      // Network failure / abort — retryable. An AbortError is classified
      // transient by the resolver; wrap anything else as transient too.
      if (err instanceof Error && err.name === 'AbortError') throw err;
      throw new TransientFactError(`fact source request failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      clearTimeout(timer);
    }

    if (this.notFound.has(res.status)) {
      // A DEFINITIVE not-found: the source answered, the record simply is not there.
      return { kind: 'unknown', reason: `resource not found (HTTP ${res.status})`, cause: 'not_found' };
    }
    if (res.status === 429 || res.status >= 500) {
      // Rate-limited or server error — transient, retry.
      throw new TransientFactError(`fact source transient HTTP ${res.status}`);
    }
    if (res.status >= 400) {
      // Other client error — definitive, not retryable.
      return { kind: 'unknown', reason: `fact source client error (HTTP ${res.status})` };
    }

    let body: unknown;
    try {
      body = await res.json();
    } catch {
      return { kind: 'unknown', reason: 'fact source returned a non-JSON body' };
    }

    return { kind: 'facts', facts: this.project(body) };
  }

  /** Project a response body into generic facts using the field mapping. */
  private project(body: unknown): Facts {
    const facts: Facts = {};
    if (this.cfg.fieldMapping) {
      for (const [factName, path] of Object.entries(this.cfg.fieldMapping)) {
        const v = getPath(body, path);
        const coerced = toFactValue(v);
        if (coerced !== undefined) facts[factName] = coerced;
      }
      return facts;
    }
    // No mapping: treat a flat object response as the facts directly.
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
        const coerced = toFactValue(v);
        if (coerced !== undefined) facts[k] = coerced;
      }
    }
    return facts;
  }
}

function getPath(obj: unknown, path: string): unknown {
  let current: unknown = obj;
  for (const part of path.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/** Coerce a JSON value into a FactScalar or scalar array; drop anything else. */
function toFactValue(v: unknown): FactScalar | Array<FactScalar> | undefined {
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) {
    const scalars = v.filter(
      (x): x is FactScalar =>
        typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean',
    );
    return scalars;
  }
  return undefined;
}
