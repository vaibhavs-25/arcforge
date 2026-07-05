# CapabilityOS — Capability Coverage: Limitations & Roadmap

> Internal notes. Compiled 2026-07-05. What the generation pipeline + execution
> proxy can and cannot turn into governed capabilities today, and how to expand.

---

## ✅ What it can build today (the sweet spot)
- **REST APIs with an OpenAPI 3.x or Swagger 2.0 spec** — any HTTP endpoint the spec describes.
- Path / query / header parameters and **JSON request bodies**.
- **Simple call-time auth** — a bearer token or API-key header, forwarded via `X-Auth-Target`.
- **Synchronous request → JSON response**, under ~30 seconds.

Covers most SaaS REST APIs (Stripe, GitHub, etc.). Boundaries below are sharp.

## ❌ What it cannot build (root cause in the code)

| Cannot build | Why |
|---|---|
| APIs with **no OpenAPI spec** (human docs only) | Pipeline requires a structured spec as input |
| **Non-REST protocols** — GraphQL, gRPC, SOAP, WebSockets | Proxy only does a single HTTP `fetch`; no protocol adapters |
| APIs needing **real auth flows** — OAuth2 login/refresh, session cookies | Proxy only forwards a header; no credential vault, token refresh, cookie mgmt |
| **No-API / browser-only targets** (e.g. LinkedIn messaging) | Needs headless-browser workers + session cookies + proxies (designed, not built) |
| **Long-running ops (>29s)** | API Gateway 29s + proxy 30s timeout; async SQS/`taskId` path designed, not built |
| **Streaming responses** (SSE, chunked, live feeds, LLM streaming) | Proxy reads the full body once; no streaming |
| **Binary / file upload / multipart** | Body is `JSON.stringify`'d; response is JSON-or-text only |
| APIs requiring **request signing** (AWS SigV4, HMAC) | No per-request signing logic in the proxy |
| **Multi-step workflows as one tool** | Each capability = one endpoint; the agent chains calls |

## 🛠 Roadmap to expand coverage (ordered by value)

1. **No-spec APIs → LLM-assisted spec generation.** Feed API docs/HTML to an LLM →
   produce an OpenAPI spec → run the existing pipeline. Biggest reach for least infra;
   also makes the "LLM-orchestrated" claim real.
2. **OAuth / session / cookie auth → credential vault (design doc F-1→F-3).** Encrypted
   `target_credentials`, token-refresh cron, runtime injection at the proxy. Unlocks
   Google, Slack, Notion, etc. Required for the payments-vertical wedge.
3. **Long-running + browser targets → async workers (F-4/F-5).** SQS + `202 taskId` +
   status polling; ECS Fargate Playwright workers with session cookies for no-API targets.
   Flashiest (LinkedIn-style automation), heaviest/riskiest (ToS, proxies, cost) — do after
   design-partner pull.
4. **Streaming → SSE pass-through** in the proxy (or a streaming execution path).
5. **Protocol adapters** — GraphQL (queries/mutations as tools), SOAP-via-WSDL,
   gRPC-via-reflection; self-contained plugins alongside `openapiAdapter`/`swaggerAdapter`.
6. **Request signing + binary/multipart** — signing layer + content-type handling in the proxy.

## Sequencing recommendation
- **#1 (LLM spec-gen)** and **#2 (credential vault)** convert "can't → can" for the most
  real-world APIs and align with existing claims/docs. Do these first.
- **#3 (async/browser)** after design-partner pull.
- Rest are incremental.

**YC framing:** *"Today we govern spec'd REST APIs. The roadmap — LLM spec generation, a
credential vault, and async workers — extends the same governance layer to any API and
eventually any action, including no-API targets."*
