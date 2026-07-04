// ---------------------------------------------------------------------------
// Server-side client for the CapabilityOS REST API.
// Runs only in BFF route handlers — holds the gateway key, never sent to the browser.
// ---------------------------------------------------------------------------

const API_URL = process.env.CAPABILITYOS_API_URL ?? '';
const GATEWAY_KEY = process.env.CAPABILITYOS_GATEWAY_KEY ?? '';

export interface CapiResult<T = any> {
  status: number;
  data: T;
}

/**
 * Call the CapabilityOS API. `providerKey` is the signed-in developer's own key
 * (from their session) and authorizes actions as that provider.
 */
export async function capiFetch<T = any>(
  path: string,
  opts: { method?: string; body?: unknown; providerKey?: string } = {},
): Promise<CapiResult<T>> {
  if (!API_URL) throw new Error('CAPABILITYOS_API_URL is not configured');

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (GATEWAY_KEY) headers['X-Api-Key'] = GATEWAY_KEY;
  if (opts.providerKey) headers['Authorization'] = `ApiKey ${opts.providerKey}`;

  const res = await fetch(`${API_URL}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    cache: 'no-store',
  });

  const text = await res.text();
  let data: any;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

/** Public self-registration — returns a fresh provider key for an email. */
export async function registerProvider(email: string, name: string): Promise<CapiResult> {
  return capiFetch('/v1/register', { method: 'POST', body: { email, name } });
}
