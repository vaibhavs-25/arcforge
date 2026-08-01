#!/usr/bin/env node
// ---------------------------------------------------------------------------
// CapabilityOS MCP bridge
//
// A thin, dependency-free MCP (Model Context Protocol) server that exposes a
// deployed CapabilityOS control plane to any MCP-compatible agent (Claude
// Code / Desktop, Cursor, custom clients).
//
// It lets an agent:
//   • discover registered capabilities         (list_capabilities, get_capability)
//   • create new ones                            (register_capability — direct,
//                                                 register_api_from_openapi — spec → pipeline)
//   • check async generation status              (get_generation_status)
//   • invoke a capability, fully governed        (invoke_capability)
//
// Every invoke flows through CapabilityOS's auth → policy → rate-limit →
// circuit-breaker → audit pipeline, so governance decisions (allow / deny /
// approval-required / rate-limited) are surfaced back to the agent verbatim.
//
// Transport: stdio, newline-delimited JSON-RPC 2.0.
//
// Required environment:
//   CAPABILITYOS_API_URL      e.g. https://xxxx.execute-api.us-east-1.amazonaws.com/v1
//   CAPABILITYOS_GATEWAY_KEY  API Gateway usage-plan key  (X-Api-Key header)
//   CAPABILITYOS_PROVIDER_KEY CapabilityOS provider key   (Authorization: ApiKey ...)
// ---------------------------------------------------------------------------

import { createInterface } from 'node:readline';

const API_URL = (process.env.CAPABILITYOS_API_URL ?? '').replace(/\/$/, '');
const GATEWAY_KEY = process.env.CAPABILITYOS_GATEWAY_KEY ?? '';
const PROVIDER_KEY = process.env.CAPABILITYOS_PROVIDER_KEY ?? '';

const SERVER_INFO = { name: 'capabilityos-bridge', version: '0.1.1' };

// ── HTTP helper ────────────────────────────────────────────────────────────
async function apiCall(method, path, body, extraHeaders) {
  if (!API_URL) throw new Error('CAPABILITYOS_API_URL is not set');
  const headers = { 'Content-Type': 'application/json' };
  if (GATEWAY_KEY) headers['X-Api-Key'] = GATEWAY_KEY;
  if (PROVIDER_KEY) headers['Authorization'] = `ApiKey ${PROVIDER_KEY}`;
  if (extraHeaders) Object.assign(headers, extraHeaders);
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// ── Tool definitions ─────────────────────────────────────────────────────────
const TOOLS = [
  {
    name: 'list_capabilities',
    description:
      'List capabilities registered in CapabilityOS. Optionally filter with a search query. ' +
      'Returns each capability id, name, and description so you can pick one to invoke.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword search (e.g. "post", "payment").' },
      },
    },
  },
  {
    name: 'get_capability',
    description:
      'Get full detail for one capability by id: input schema, invocation method, risk, version. ' +
      'Call this before invoke_capability to learn the exact parameters required.',
    inputSchema: {
      type: 'object',
      properties: { capability_id: { type: 'string' } },
      required: ['capability_id'],
    },
  },
  {
    name: 'register_capability',
    description:
      'Register a single capability directly (synchronous). Use when you already know the endpoint. ' +
      'Returns the new capability id immediately.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Unique name, e.g. get_weather.' },
        description: { type: 'string' },
        inputSchema: { type: 'object', description: 'JSON Schema of the tool input.' },
        outputSchema: { type: 'object', description: 'JSON Schema of the response.' },
        invocationMethod: {
          type: 'object',
          description:
            'How to call the upstream API: { baseUrl, path, method, parameters:[{name,in,required,schema}], hasRequestBody }.',
        },
        category: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['name', 'description', 'inputSchema', 'outputSchema', 'invocationMethod'],
    },
  },
  {
    name: 'register_api_from_openapi',
    description:
      'Register an entire API from an OpenAPI/Swagger spec. Starts the generation pipeline, which ' +
      'compiles the spec into governed MCP tools. Polls briefly; if still running, returns an ' +
      'executionId you can pass to get_generation_status.',
    inputSchema: {
      type: 'object',
      properties: {
        specContent: { type: 'string', description: 'The raw OpenAPI/Swagger spec (JSON or YAML text).' },
        specTitle: { type: 'string', description: 'A title for this API.' },
        contentType: {
          type: 'string',
          enum: ['application/json', 'application/yaml'],
          description: 'Defaults to application/json.',
        },
      },
      required: ['specContent', 'specTitle'],
    },
  },
  {
    name: 'get_generation_status',
    description: 'Check the status of a generation pipeline run started by register_api_from_openapi.',
    inputSchema: {
      type: 'object',
      properties: { executionId: { type: 'string' } },
      required: ['executionId'],
    },
  },
  {
    name: 'invoke_capability',
    description:
      'Invoke a registered capability through the governed execution proxy. Every call is ' +
      'authenticated, policy-checked, rate-limited, and audited. If a policy blocks the call you ' +
      'will receive the governance decision (e.g. POLICY_DENIED / approval_required) instead of a result.',
    inputSchema: {
      type: 'object',
      properties: {
        capability_id: { type: 'string' },
        parameters: { type: 'object', description: 'Input parameters matching the capability input schema.' },
        agentId: { type: 'string', description: 'Optional agent identifier used for policy scoping.' },
        auth_token: {
          type: 'string',
          description:
            'Optional credential for the TARGET API (not CapabilityOS). Forwarded securely to the ' +
            'upstream as its Authorization header — e.g. "Bearer sk_test_..." for Stripe. Omit for public APIs.',
        },
      },
      required: ['capability_id', 'parameters'],
    },
  },
];

// ── Tool implementations ─────────────────────────────────────────────────────
async function runTool(name, args) {
  switch (name) {
    case 'list_capabilities': {
      const q = args.query ? `?query=${encodeURIComponent(args.query)}` : '';
      const { status, data } = await apiCall('GET', `/v1/capabilities${q}`);
      if (status !== 200) return err(`list failed (HTTP ${status})`, data);
      const items = (data.results ?? []).map((c) => ({
        id: c.id, name: c.name, description: c.description,
        maintenanceStatus: c.maintenanceStatus,
      }));
      return ok({ total: data.total ?? items.length, capabilities: items });
    }

    case 'get_capability': {
      const { status, data } = await apiCall('GET', `/v1/capabilities/${encodeURIComponent(args.capability_id)}`);
      if (status !== 200) return err(`get failed (HTTP ${status})`, data);
      return ok(data);
    }

    case 'register_capability': {
      const { status, data } = await apiCall('POST', '/v1/capabilities', {
        name: args.name,
        description: args.description,
        inputSchema: args.inputSchema,
        outputSchema: args.outputSchema,
        invocationMethod: args.invocationMethod,
        category: args.category,
        tags: args.tags,
      });
      if (status === 201) return ok({ registered: true, id: data.id, name: data.name, version: data.version });
      if (status === 409) return err(`A capability named '${args.name}' already exists for this provider.`, data);
      return err(`register failed (HTTP ${status})`, data);
    }

    case 'register_api_from_openapi': {
      const specBase64 = Buffer.from(String(args.specContent), 'utf-8').toString('base64');
      const start = await apiCall('POST', '/v1/generate', {
        specContent: specBase64,
        contentType: args.contentType ?? 'application/json',
        specTitle: args.specTitle,
      });
      if (start.status !== 202 && start.status !== 200) {
        return err(`generation failed to start (HTTP ${start.status})`, start.data);
      }
      const executionId = start.data.executionId;
      // Poll briefly (~48s) so quick specs resolve inline.
      let last = start.data;
      for (let i = 0; i < 12; i++) {
        await sleep(4000);
        const st = await apiCall('GET', `/v1/generate/${encodeURIComponent(executionId)}`);
        last = st.data;
        if (last.status === 'SUCCEEDED') {
          return ok({ status: 'SUCCEEDED', executionId, output: last.output });
        }
        if (last.status === 'FAILED') {
          return err(`generation FAILED`, last.error ?? last);
        }
      }
      return ok({
        status: last.status ?? 'RUNNING',
        executionId,
        note: 'Still running — call get_generation_status with this executionId.',
      });
    }

    case 'get_generation_status': {
      const { status, data } = await apiCall('GET', `/v1/generate/${encodeURIComponent(args.executionId)}`);
      if (status !== 200) return err(`status lookup failed (HTTP ${status})`, data);
      return ok(data);
    }

    case 'invoke_capability': {
      // Target-API credential resolution order: explicit per-call arg, else a
      // credential configured on the bridge itself (CAPABILITYOS_TARGET_AUTH).
      // The env path lets an operator hold the downstream secret in config so
      // the agent never sees or handles it.
      const targetAuth = args.auth_token || process.env.CAPABILITYOS_TARGET_AUTH || '';
      const extraHeaders = targetAuth ? { 'X-Auth-Target': targetAuth } : undefined;
      const { status, data } = await apiCall('POST', `/v1/invoke/${encodeURIComponent(args.capability_id)}`, {
        parameters: args.parameters ?? {},
        ...(args.agentId ? { agentId: args.agentId } : {}),
      }, extraHeaders);
      if (status === 200) return ok({ governance: 'allowed', result: data.result, latency_ms: data.latency_ms });
      // Surface governance decisions verbatim so the agent understands *why*.
      return ok({
        governance: 'blocked_or_error',
        httpStatus: status,
        detail: data,
        note:
          status === 403 ? 'Denied by policy (POLICY_DENIED).'
          : status === 202 ? 'Human approval required before this action can run.'
          : status === 429 ? 'Rate limit exceeded.'
          : 'Upstream or validation error.',
      });
    }

    default:
      return err(`Unknown tool: ${name}`);
  }
}

function ok(obj) { return { content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }] }; }
function err(msg, detail) {
  return { content: [{ type: 'text', text: JSON.stringify({ error: msg, detail }, null, 2) }], isError: true };
}

// ── JSON-RPC / MCP stdio loop ────────────────────────────────────────────────
function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }
function reply(id, result) { send({ jsonrpc: '2.0', id, result }); }
function replyErr(id, code, message) { send({ jsonrpc: '2.0', id, error: { code, message } }); }

const rl = createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  const raw = line.trim();
  if (!raw) return;
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }
  const { id, method, params } = msg;

  try {
    if (method === 'initialize') {
      reply(id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      });
    } else if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      // notifications have no id — no response
    } else if (method === 'ping') {
      reply(id, {});
    } else if (method === 'tools/list') {
      reply(id, { tools: TOOLS });
    } else if (method === 'tools/call') {
      const result = await runTool(params?.name, params?.arguments ?? {});
      reply(id, result);
    } else if (id !== undefined) {
      replyErr(id, -32601, `Method not found: ${method}`);
    }
  } catch (e) {
    if (id !== undefined) {
      // Return as a tool error payload rather than a transport error where possible.
      reply(id, err(`Bridge error: ${e.message}`));
    }
  }
});
