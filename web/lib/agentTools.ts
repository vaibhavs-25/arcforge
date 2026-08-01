// ---------------------------------------------------------------------------
// Demo tool implementations — LOCAL mode (no AWS required).
//
// The governance logic (policy check, audit) runs right here in the web app,
// and allowed charges go straight to Stripe (TEST mode) — so the full demo
// works with zero AWS and zero cost. This mirrors the behavior of the
// AWS-hosted CapabilityOS governance layer: check policy → allow/deny → log.
//
// Flip to the AWS-hosted backend by setting DEMO_MODE=aws once AWS is live.
// ---------------------------------------------------------------------------

const MODE = (process.env.DEMO_MODE ?? 'local').toLowerCase();
const IS_LOCAL = MODE !== 'aws';

const STRIPE_AUTH = process.env.CAPABILITYOS_STRIPE_AUTH ?? ''; // "Bearer sk_test_..."
const POLICY_LIMIT_USD = Number(process.env.DEMO_POLICY_LIMIT_USD ?? 500);

// --- AWS-mode config (only used when DEMO_MODE=aws) ---
const API_URL = (process.env.CAPABILITYOS_API_URL ?? '').replace(/\/$/, '');
const GATEWAY_KEY = process.env.CAPABILITYOS_GATEWAY_KEY ?? '';
const PROVIDER_KEY = process.env.CAPABILITYOS_DEMO_PROVIDER_KEY ?? '';

/** State carried across tool calls within a single agent run. */
export interface AgentState {
  paymentCapId?: string;
  paymentCapName?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Tool: list_capabilities
// ---------------------------------------------------------------------------
export async function listCapabilities(): Promise<{ count: number; tools: string[]; error?: string }> {
  if (IS_LOCAL) {
    // The agent starts with a few unrelated tools — nothing for Stripe yet.
    const tools = ['getCurrentWeather', 'getPublicHolidays', 'getCountryByName', 'listPosts'];
    return { count: tools.length, tools };
  }
  const { status, data } = await capiAws('GET', '/v1/capabilities?pageSize=50');
  if (status !== 200) return { count: 0, tools: [], error: `CapabilityOS API returned HTTP ${status}` };
  const tools = (data.results ?? []).map((c: any) => c.name);
  return { count: data.total ?? tools.length, tools };
}

// ---------------------------------------------------------------------------
// Tool: create_payment_capability
// ---------------------------------------------------------------------------
export async function createPaymentCapability(state: AgentState) {
  const rand = Math.random().toString(36).slice(2, 7);
  const name = `chargeCustomer_${rand}`;

  if (IS_LOCAL) {
    // Register the tool with the local governance layer (in-memory for the run).
    state.paymentCapId = `local_${rand}`;
    state.paymentCapName = name;
    return { capability_id: state.paymentCapId, name, classified_as: 'payment', risk: 'medium', governed: true };
  }

  // AWS mode: run it through the real generation pipeline.
  const spec = buildStripeSpec(name);
  const specBase64 = Buffer.from(JSON.stringify(spec), 'utf-8').toString('base64');
  const start = await capiAws('POST', '/v1/generate', { specContent: specBase64, contentType: 'application/json', specTitle: name });
  if (start.status !== 200 && start.status !== 202) throw new Error(`generation failed to start (HTTP ${start.status})`);
  let capId: string | undefined = start.data?.output?.capabilityIds?.[0];
  const executionId = start.data?.executionId;
  for (let i = 0; !capId && executionId && i < 15; i++) {
    await sleep(3000);
    const st = await capiAws('GET', `/v1/generate/${encodeURIComponent(executionId)}`);
    if (st.data?.status === 'SUCCEEDED') { capId = st.data?.output?.capabilityIds?.[0]; break; }
    if (st.data?.status === 'FAILED') throw new Error('generation FAILED');
  }
  if (!capId) throw new Error('capability generation did not complete');
  state.paymentCapId = capId;
  state.paymentCapName = name;
  return { capability_id: capId, name, classified_as: 'payment', risk: 'medium', governed: true };
}

// ---------------------------------------------------------------------------
// Tool: charge_customer  (the governance decision happens here)
// ---------------------------------------------------------------------------
export async function chargeCustomer(state: AgentState, amountUsd: number) {
  if (!state.paymentCapId) {
    return { governance: 'error', amount_usd: amountUsd, reason: 'No payment capability yet — create one first.' };
  }

  if (IS_LOCAL) {
    // --- GOVERNANCE: policy check ---
    if (amountUsd > POLICY_LIMIT_USD) {
      return {
        governance: 'blocked',
        amount_usd: amountUsd,
        reason: `Payments over $${POLICY_LIMIT_USD} are blocked by policy — high-value charges require manual review.`,
      };
    }
    // --- Allowed: real Stripe test-mode charge ---
    const key = STRIPE_AUTH.replace(/^Bearer\s+/i, '');
    if (!key) return { governance: 'error', amount_usd: amountUsd, reason: 'Stripe key not configured.' };
    const body = `amount=${Math.round(amountUsd * 100)}&currency=usd&payment_method_types[]=card`;
    const res = await fetch('https://api.stripe.com/v1/payment_intents', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const data: any = await res.json().catch(() => ({}));
    if (res.ok) return { governance: 'allowed', amount_usd: amountUsd, payment_id: data.id, payment_status: data.status };
    return { governance: 'error', amount_usd: amountUsd, reason: data?.error?.message ?? `Stripe HTTP ${res.status}` };
  }

  // AWS mode: invoke through the governed proxy.
  const { status, data } = await capiAws(
    'POST',
    `/v1/invoke/${state.paymentCapId}`,
    { parameters: { _body: { amount: Math.round(amountUsd * 100), currency: 'usd', payment_method_types: ['card'] } } },
    STRIPE_AUTH,
  );
  if (status === 200) return { governance: 'allowed', amount_usd: amountUsd, payment_id: data?.result?.id, payment_status: data?.result?.status };
  const reason = data?.error?.message ?? data?.message ?? 'Blocked by policy';
  const blocked = status === 403 || data?.error?.code === 'POLICY_DENIED';
  return { governance: blocked ? 'blocked' : 'error', amount_usd: amountUsd, http: status, reason };
}

// ---------------------------------------------------------------------------
// Fetch what the generation pipeline produced — the registered capability's
// name, endpoint, inputs, and auto-assigned risk. Used to SHOW the registry
// entry in the UI right after building.
// ---------------------------------------------------------------------------
export async function getCapabilityDetail(
  state: AgentState,
): Promise<{ name: string; endpoint: string; method: string; inputs: string[]; risk: string } | null> {
  if (!state.paymentCapId) return null;

  if (IS_LOCAL) {
    return {
      name: state.paymentCapName || 'chargeCustomer',
      endpoint: 'https://api.stripe.com/v1/payment_intents',
      method: 'POST',
      inputs: ['amount', 'currency'],
      risk: 'medium',
    };
  }

  const { status, data } = await capiAws('GET', `/v1/capabilities/${state.paymentCapId}`);
  if (status !== 200) return null;

  let inputs: string[] = [];
  try {
    const schema = typeof data.inputSchema === 'string' ? JSON.parse(data.inputSchema) : data.inputSchema;
    const bodyProps = schema?.properties?._body?.properties ?? schema?.properties ?? {};
    inputs = Object.keys(bodyProps).filter((k) => k !== '_body');
  } catch { /* ignore */ }

  let endpoint = 'https://api.stripe.com/v1/payment_intents';
  let method = 'POST';
  try {
    const im = typeof data.invocationMethod === 'string' ? JSON.parse(data.invocationMethod) : data.invocationMethod;
    endpoint = `${im.baseUrl}${im.path}`;
    method = im.method;
  } catch { /* ignore */ }

  return { name: data.name, endpoint, method, inputs, risk: data.riskLevel ?? 'medium' };
}

// ---------------------------------------------------------------------------
// Helpers (AWS mode only)
// ---------------------------------------------------------------------------
async function capiAws(method: string, path: string, body?: unknown, targetAuth?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (GATEWAY_KEY) headers['X-Api-Key'] = GATEWAY_KEY;
  if (PROVIDER_KEY) headers['Authorization'] = `ApiKey ${PROVIDER_KEY}`;
  if (targetAuth) headers['X-Auth-Target'] = targetAuth;
  const res = await fetch(`${API_URL}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  const text = await res.text();
  let data: any; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

function buildStripeSpec(operationId: string) {
  return {
    openapi: '3.0.0',
    info: { title: operationId, version: '1.0.0', description: 'Charge a customer via Stripe.' },
    servers: [{ url: 'https://api.stripe.com' }],
    paths: {
      '/v1/payment_intents': {
        post: {
          operationId,
          summary: 'Charge a customer',
          requestBody: {
            required: true,
            content: {
              'application/x-www-form-urlencoded': {
                schema: {
                  type: 'object',
                  properties: {
                    amount: { type: 'integer' },
                    currency: { type: 'string' },
                    payment_method_types: { type: 'array', items: { type: 'string' } },
                  },
                  required: ['amount', 'currency'],
                },
              },
            },
          },
          responses: { '200': { description: 'Payment created' } },
        },
      },
    },
  };
}
