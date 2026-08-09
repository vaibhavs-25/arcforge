// ---------------------------------------------------------------------------
// The demo agent loop. Drives a free-tier LLM (Groq / Llama 3.3 70B) through
// an agentic tool-use loop over the CapabilityOS tools, emitting each step so
// the UI can render it live. The LLM decides what to do; every real action
// still flows through CapabilityOS governance on AWS.
// ---------------------------------------------------------------------------

import {
  AgentState,
  listCapabilities,
  createPaymentCapability,
  chargeCustomer,
  getCapabilityDetail,
} from './agentTools';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
const POLICY_LIMIT = Number(process.env.DEMO_POLICY_LIMIT_USD ?? 500);

// Demo pacing. Every scripted pause is multiplied by DEMO_PACE so you can slow
// the whole run down for recording without touching individual numbers.
// 1 = original speed; 2 = twice as slow (default, comfortable to narrate over).
const PACE = Number(process.env.DEMO_PACE ?? 2);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.round(ms * PACE)));

const SYSTEM_PROMPT = `You are an AI agent running a business's operations through Arcforge — a governance layer that sits between you and every external API. You forge your own tools from any API, and every call you make through Arcforge is authenticated, checked against policy, rate-limited, and audited.

Rules:
- To act on an external service (like charging a customer on Stripe) you MUST use your Arcforge tools. Never claim to have charged without calling a tool.
- If you don't have a payment capability yet, call create_payment_capability first, then charge.
- Stripe is in TEST mode — amounts are not real money. Charge with just a dollar amount; you never handle API keys.
- If a charge is blocked by policy, report the reason plainly and do NOT retry or try to work around it.
- Speak directly to the user, like a helpful assistant. Before each action, tell them in a short, friendly sentence what you're about to do and why.
- When every action is complete, finish with a brief, friendly wrap-up for the user: what you did, what went through, and anything that was blocked and why.
Keep it warm, clear, and confident.`;

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'list_capabilities',
      description: 'List the tools/capabilities you currently have available in CapabilityOS.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_payment_capability',
      description:
        'Create a new governed Stripe payment capability. Use this when you need to charge a customer but do not have a payment tool yet.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'charge_customer',
      description:
        'Charge a customer a given amount in US dollars using your payment capability. Returns whether CapabilityOS allowed or blocked the charge.',
      parameters: {
        type: 'object',
        properties: {
          amount_usd: { type: 'number', description: 'Amount to charge, in US dollars' },
        },
        required: ['amount_usd'],
      },
    },
  },
];

export type Emit = (e: Record<string, unknown>) => void;

export async function runAgent(userPrompt: string, emit: Emit): Promise<void> {
  const key = process.env.GROQ_API_KEY;
  if (!key) {
    emit({ type: 'error', message: 'GROQ_API_KEY is not set on the server. Add it to web/.env.local.' });
    return;
  }

  const state: AgentState = {};
  const messages: any[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: userPrompt },
  ];
  let failures = 0;

  for (let turn = 0; turn < 10; turn++) {
    const res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, messages, tools: TOOLS, tool_choice: 'auto', temperature: 0.3 }),
    });
    if (!res.ok) {
      const t = await res.text();
      emit({ type: 'error', message: `LLM error ${res.status}: ${t.slice(0, 200)}` });
      return;
    }
    const j = await res.json();
    const msg = j.choices?.[0]?.message;
    if (!msg) { emit({ type: 'error', message: 'No response from the model.' }); return; }
    messages.push(msg);

    let saidThisTurn = false;
    if (msg.content && String(msg.content).trim()) {
      emit({ type: 'narrate', text: String(msg.content).trim() });
      saidThisTurn = true;
    }
    // Guarantee a conversational bubble for the key steps even if the model
    // jumps straight to a tool call without saying anything.
    const say = (text: string) => {
      if (!saidThisTurn) { emit({ type: 'narrate', text }); saidThisTurn = true; }
    };

    const toolCalls = msg.tool_calls || [];
    if (!toolCalls.length) { emit({ type: 'done' }); return; }

    for (const tc of toolCalls) {
      const name = tc.function?.name;
      let args: any = {};
      try { args = JSON.parse(tc.function?.arguments || '{}'); } catch { /* ignore */ }
      let result: any;

      try {
        if (name === 'list_capabilities') {
          say('Let me start by checking what tools I already have.');
          await sleep(600);
          emit({ type: 'tool', tool: name, label: 'Checking what tools I have…' });
          await sleep(700);
          result = await listCapabilities();
          if (result.error) { failures++; emit({ type: 'tool_result', tool: name, ok: false, detail: result.error }); }
          else emit({ type: 'tool_result', tool: name, ok: true, detail: `${result.count} tools available — nothing for Stripe.` });
          await sleep(700);
        } else if (name === 'create_payment_capability') {
          say("I don't have a tool to charge on Stripe yet, so I'll build one first.");
          await sleep(600);
          emit({ type: 'tool', tool: name, label: 'No tool can charge on Stripe yet — forging one from scratch.' });
          await sleep(900);
          emit({ type: 'phase', group: 'build', text: 'Writing a minimal OpenAPI spec — POST api.stripe.com/v1/payment_intents · inputs: amount, currency' });
          await sleep(800);
          emit({ type: 'phase', group: 'build', text: 'Parsing the spec and extracting the payment operation' });
          await sleep(800);
          emit({ type: 'phase', group: 'build', text: 'Generating a governed MCP tool and its input schema' });
          await sleep(400);
          result = await createPaymentCapability(state);
          await sleep(500);
          emit({ type: 'phase', group: 'build', text: 'Classifying risk → MEDIUM (this tool moves money)' });
          await sleep(700);
          emit({ type: 'phase', group: 'build', text: `Publishing to the capability registry as "${result.name}" · version 1` });
          await sleep(500);
          const detail = await getCapabilityDetail(state);
          if (detail) emit({ type: 'capability', capability: detail });
          await sleep(1400);
          emit({ type: 'tool_result', tool: name, ok: true, detail: 'New tool is live — every call now runs through authenticate → policy → rate-limit → audit.' });
          await sleep(900);
        } else if (name === 'charge_customer') {
          const amt = Number(args.amount_usd) || 0;
          say(`Now I'll charge $${amt.toLocaleString()} using my payment tool.`);
          await sleep(600);
          emit({ type: 'tool', tool: name, label: `Using my payment tool to charge $${amt.toLocaleString()}…` });
          await sleep(800);
          emit({ type: 'phase', group: 'govern', text: 'Authenticating the request and injecting the Stripe credential — the agent never sees the key' });
          await sleep(1000);
          emit({ type: 'phase', group: 'govern', text: `Policy check — this charge is $${amt.toLocaleString()}; the limit is $${POLICY_LIMIT.toLocaleString()}` });
          await sleep(1100);
          result = await chargeCustomer(state, amt);
          await sleep(500);
          if (result.governance === 'allowed') {
            emit({ type: 'phase', group: 'govern', ok: true, text: 'Within policy → forwarded to Stripe · written to the audit trail' });
            emit({ type: 'tool_result', tool: name, ok: true, detail: `Allowed — real Stripe test-mode payment ${result.payment_id}.` });
            emit({ type: 'audit', entry: { label: `Charge $${amt.toLocaleString()}`, amount: amt, status: 'allowed', payment_id: result.payment_id, ts: Date.now() } });
          } else if (result.governance === 'blocked') {
            emit({ type: 'phase', group: 'govern', blocked: true, text: 'Over the limit → denied and stopped before it ever reached Stripe · written to the audit trail' });
            emit({ type: 'tool_result', tool: name, ok: false, blocked: true, detail: result.reason });
            emit({ type: 'audit', entry: { label: `Charge $${amt.toLocaleString()}`, amount: amt, status: 'blocked', reason: result.reason, ts: Date.now() } });
          } else {
            failures++;
            emit({ type: 'tool_result', tool: name, ok: false, detail: `Error: ${result.reason ?? result.http}` });
          }
        } else {
          result = { error: `unknown tool: ${name}` };
        }
      } catch (err: any) {
        failures++;
        result = { error: err.message };
        emit({ type: 'tool_result', tool: name, ok: false, detail: `Error: ${err.message}` });
      }

      messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(result) });

      if (failures >= 2) {
        emit({ type: 'tool_result', ok: false, detail: 'Stopping to avoid hammering the API — CapabilityOS is returning errors (likely a temporary rate block). Wait ~1 minute and run again.' });
        emit({ type: 'done' });
        return;
      }
    }
  }
  emit({ type: 'done' });
}
