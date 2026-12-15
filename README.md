# Arcforge

**A governance layer between AI agents and the APIs they call.** Agents can act — even build their own tools — but every call is authenticated, policy-checked, rate-limited, and audited *before* it ever reaches the real service.

> Give agents power. Keep the guardrails.

---

## 🎥 See it in 90 seconds

- **Live Agent Console:** https://web-theta-ten-55.vercel.app/agent
- **Architecture diagram:** https://web-theta-ten-55.vercel.app/architecture.html
- **Video walkthrough:** https://drive.google.com/file/d/1eACdW95qVloNetFaf_8vQjIl0658YJec/view?usp=sharing

In the demo, an AI agent is asked to handle two payments. It has **no payment tool**, so it:

1. writes a minimal **OpenAPI spec** for Stripe's charge endpoint,
2. runs it through Arcforge's **generation pipeline** and registers it as a governed tool — **no code deployed**,
3. makes a **real $50 Stripe payment** — allowed by policy,
4. tries a **$9,999 charge** — **blocked by policy, before it ever reaches Stripe**.

The agent built and used its own tool, but it couldn't cross a limit a human set.

---

## Why Arcforge

As agents start taking real actions — moving money, calling APIs, touching production systems — the hard part isn't giving them capabilities. It's making every action **safe, permissioned, and auditable**. Arcforge is the control plane that sits **in the request path** and enforces exactly that, without the agent ever holding a credential.

---

## How it works

```
                ┌──────────────────────── Arcforge ────────────────────────┐
  AI agent ─▶   │  FORGE (build a tool)          ARC (govern every call)    │  ─▶  External API
 (Claude,       │  OpenAPI spec                  authenticate               │      (Stripe,
  Cursor,       │    → parse                       → policy  (RBAC + ABAC)   │       Twilio,
  custom,       │    → generate MCP tool           → rate limit             │       any REST)
  web console)  │    → classify risk               → circuit breaker        │
                │    → register (Postgres)         → credential injection   │
                │                                  → audit                   │
                └───────────────────────────────────────────────────────────┘
                     allow → forward to the API          deny → stopped before egress
```

**Forge (generation):** any OpenAPI spec becomes a governed, versioned tool in the registry — parsed, risk-classified, and stored. No code is compiled or deployed.

**Arc (governance):** every invocation runs through `authenticate → policy → rate-limit → circuit-breaker → credential-injection → audit`. The agent never sees a key (credentials are injected server-side at egress), and denied calls are stopped **before** they leave for the real API.

---

## Design documentation

- **High-Level Design (HLD):** https://docs.google.com/document/d/1cpr1Cay1F0TLblPCeEqoTvdbK4UewcMH_Ukp5P0ur1g/edit
- **Low-Level Design (LLD):** https://docs.google.com/document/d/1kNfpmQqgiqxiyVEvt1KtvOkiyT1qkFq7-RQbPYznfUQ/edit

The HLD covers the system overview, architecture, and design principles. The LLD covers the as-built internals: the Arc decision pipeline, the policy model, bounded action claims, server-held fact verification, the data model, and the error taxonomy.

---

## Features

| Capability | What it does |
|---|---|
| **Generation pipeline** | OpenAPI spec → callable, versioned MCP tool, registered on the fly |
| **Policy engine** | RBAC + attribute-based conditions (e.g. `_body.amount > 50000`), DENY precedence |
| **Credential injection** | Secrets stored server-side and injected at call time; the agent never holds them |
| **Execution proxy** | Validates, forwards, and records every invocation |
| **SSRF guard** | Blocks unsafe outbound targets before egress |
| **Rate limiting + circuit breaker** | Per-capability throttling and failure isolation |
| **Audit trail** | Every allowed/denied action is recorded |
| **MCP bridge** | Use Arcforge-governed tools from any MCP client (Claude, Cursor) |

---

## Tech stack

- **Backend:** TypeScript, Node.js, Express
- **Data:** PostgreSQL (capability registry, policies, audit)
- **Agent demo:** LLM tool-calling loop (OpenAI-compatible API)
- **Frontend:** Next.js (Agent Console + governance UI)
- **Deploy:** Google Cloud Run + Cloud SQL; frontend on Vercel; containerized with Docker
- The `infrastructure/` folder contains the original **AWS CDK** stacks (VPC, RDS, API Gateway, Step Functions) from before the GCP migration.

---

## Quick start — run the demo locally

The Agent Console runs the full "build a tool → use it → get blocked" flow.

```bash
cd web
cp .env.example .env.local
#   add GROQ_API_KEY   (free tier works)
#   add CAPABILITYOS_STRIPE_AUTH="Bearer sk_test_..."  (optional, for real test-mode charges)
npm install
npm run dev
# open http://localhost:3000/agent and press Run
```

`DEMO_POLICY_LIMIT_USD` (default `500`) sets the charge limit the policy enforces.

---

## Running the backend

```bash
npm install
npm run build
npm start          # Express server on PORT (default 8080), runs DB migrations on boot
```

Point it at a PostgreSQL instance via `DATABASE_URL` / `DB_*` env vars. A `Dockerfile` is included for Cloud Run (or any container host).

---

## Project structure

```
src/
  common/         shared: db, logging, SSRF guard, migrations
  auth/           API-key + JWT authentication/authorization
  registry/       capability CRUD, search, versioning
  generation/     OpenAPI parse → tool generation → publish (generateSync)
  execution/      invocation proxy, policy enforcement, circuit breaker
  server.ts       Express entrypoint (Cloud Run)
web/              Next.js Agent Console + governance UI + architecture page
mcp-bridge/       MCP stdio bridge — use Arcforge tools from Claude / Cursor
infrastructure/   original AWS CDK stacks (pre-GCP migration)
tests/            unit + property-based tests (vitest, fast-check)
```

---

## Design notes

- **Credentials never reach the agent** — injected server-side at the moment of egress.
- **Policy is data, not code** — rules live in Postgres and are evaluated per request; DENY wins.
- **Governance is in the request path** — a denied call is stopped before it reaches the real API, not cleaned up after.
- **Synchronous generation** — `generateSync` turns a spec into a registered capability in one request (no build step).
- **Form-encoding support** — handles `application/x-www-form-urlencoded` APIs like Stripe and Twilio, not just JSON.

## Hardening (from community security feedback)

After sharing an early version, engineers pressure-tested the design and found real gaps. These are now implemented:

- **Approvals bound to an artifact hash** — an approval is tied to a hash of the exact tool (endpoint + body shape + input schema + credential scope). If the tool is re-registered or changed, the hash no longer matches and the call stays gated. Closes a time-of-check / time-of-use (TOCTOU) hole where a reviewed tool could silently change semantics.
- **Velocity / cumulative budgets** — policies can set a rolling-window spend and call-count limit, so many small calls can't slip past a per-transaction cap (e.g. 201 × $49 vs a $50/tx limit).
- **Idempotency keys** — a repeated key that already succeeded is not re-executed, and the key is forwarded upstream; retries can't double-charge.
- **Normalized-request evaluation** — policy runs on the canonical parameters that will actually be sent, so a check can't be evaded by encoding tricks or numeric-as-string values.
- **Credential broker seam** — the caller can pass an opaque reference instead of a secret; the broker resolves it server-side, with a hook for short-lived, service/action/tenant-scoped credentials.
