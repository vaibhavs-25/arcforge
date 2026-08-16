// ---------------------------------------------------------------------------
// Credential broker — the agent holds a handle, never a secret.
//
// Today the agent never sees the raw key (the proxy injects it), but the safer
// model (raised by the community) is a broker: the caller passes an opaque
// reference, and the broker resolves it, server-side, to a credential that is
// ideally short-lived and scoped to a specific service/action/tenant.
//
// This module implements the broker seam. The default resolver maps a reference
// to a stored credential (from an injected store or env). The `mintShortLived`
// hook is where per-call, time-bound credentials plug in (e.g. Stripe restricted
// keys, STS tokens) without touching the call sites.
// ---------------------------------------------------------------------------

export interface CredentialStore {
  /** Resolve an opaque reference to a raw credential value, or null if unknown. */
  get(ref: string): string | null;
}

/**
 * Env-backed credential store. A reference "stripe" resolves to the env var
 * CRED_STRIPE. Keeps real secrets in the platform, never in the agent.
 */
export function envCredentialStore(env: NodeJS.ProcessEnv = process.env): CredentialStore {
  return {
    get(ref: string): string | null {
      const key = `CRED_${ref.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`;
      return env[key] ?? null;
    },
  };
}

/**
 * Resolve an opaque credential reference to a usable Authorization value.
 *
 * `mintShortLived`, when provided, is given the resolved base credential and can
 * exchange it for a short-lived, narrowly-scoped one. Returns null when the
 * reference cannot be resolved (caller should fail closed).
 */
export async function resolveCredential(
  ref: string,
  store: CredentialStore,
  mintShortLived?: (base: string, ref: string) => Promise<string>,
): Promise<string | null> {
  const base = store.get(ref);
  if (!base) return null;
  if (mintShortLived) {
    return mintShortLived(base, ref);
  }
  return base;
}
