# CapabilityOS — Product Strategy Notes

> Internal notes (not client-facing). Captured 2026-07-04.
> Topics: (1) problem validation & positioning, (2) registry maintainability.

---

## 1. Does CapabilityOS solve a real problem?

### 1.1 Honest state of founder validation
Discovery outreach to infra founders has **not yet produced substantive validation.**
Actual inbox state as of 4 Jul 2026:

| Founder | Company (domain) | Response |
|---|---|---|
| Pranay Prateek | SigNoz (observability) | Engaged — "any specific questions? I can answer async" — **no substance yet** |
| Jithendra Vepa | Observe.AI (agent observability) | "Let us chat next week" — **call not held** |
| Reeju Datta | Cashfree (payments/API) | No reply |
| Pratik Daudkhane | Decentro (API/banking infra) | No reply |
| Niyati Agarwal | Gupshup (messaging) | No reply |

**Conclusion:** two weak positive signals, zero problem-confirmation.
- **Do not** claim "founders validated this."
- **Do** frame as: *"Running discovery with infra founders across observability, payments,
  and API platforms; early engagement positive, calls being scheduled."*
- **Next step:** convert Pranay (answer his one question) and Jithendra (book the call)
  into real conversations before making validation claims.

### 1.2 Where the "real problem" evidence actually comes from (strong)
Market, not the inbox:
- ~$4.2B into action-taking agent startups in Q1 2026; **"guardrails, permissions,
  observability"** cited as the production bar.
- Incumbents building the same thing: **Composio, Arcade, Nango, Zenity, WorkOS**, and
  **AWS Bedrock AgentCore Gateway**. When incumbents build your category, the problem is real.

### 1.3 Feature → problem mapping, and the defensible wedge

| Real problem | CapabilityOS answer | Crowded? |
|---|---|---|
| Agents taking **actions** unsafely | Policy engine: allow / deny / approve, ABAC conditions (`amount > 500`) | **Wedge — least crowded** |
| **Audit / "what did the agent do"** | Per-invocation audit log + dashboards | Moderate (observability founders' turf) |
| Integration sprawl | OpenAPI → MCP generation | **Very crowded** (Composio / Arcade / AgentCore) |
| Reliability | Circuit breaker, rate limits | Table stakes |

**Positioning takeaway:** lead with **governance-first (policy + audit)** — "let agents act
*safely and accountably*." The "turn APIs into tools" part is commoditized; the safe-action
+ accountability part is what AWS Gateway and Composio under-serve. Targeting
observability/payments founders is the right instinct — validation is the missing piece.

---

## 2. Registry maintainability

The sharpest technical question and the main long-term risk.

### 2.1 What exists today (a decent foundation)
- **Versioning** — `capability_versions` with changelogs; new versions only when schemas
  change; old versions deprecatable.
- **Lifecycle** — `maintenance_status`: active → deprecated → retired, plus soft-delete.
- **Health signal** — per-capability success/failure counters, `reliability_score`, and a
  circuit breaker that trips on repeated failures.
- **Compatibility testing** — `/v1/test/capability` and `/v1/test/mcp` validate a capability
  against its spec on demand.

### 2.2 The real gap — upstream drift
A registered capability is a **snapshot** of an API's OpenAPI spec at registration time.
When the upstream API changes (renamed/removed field, new required param, auth change),
**nothing detects it** until an invocation fails.

> Observed live 4 Jul 2026: a freshly registered REST Countries capability was already
> dead (upstream API deprecated) and the registry had no idea until invocation returned
> the upstream's deprecation error.

At ~10 capabilities this is fine; at scale, drift detection *is* the product.

### 2.3 Roadmap to make it maintainable (not building yet)
1. **Scheduled compatibility tests** — run the existing `/v1/test` engine on a cron
   (EventBridge); auto-flag capabilities whose responses no longer match their schema →
   mark `degraded` / `deprecated`. (Reuses existing test engine; just runs proactively.)
2. **Drift detection / re-generation** — periodically re-fetch the source spec (when a URL
   exists), diff it, auto-publish a new version or alert the owner on breaking changes.
3. **Ownership & per-tenant isolation** — today it's a shared catalog with no owner scoping,
   so "who maintains this capability" is undefined. Per-provider isolation is a
   *maintainability* requirement, not only a security one.
4. **Reliability-driven surfacing** — use the existing `reliability_score` to demote/hide
   flaky capabilities in discovery so the catalog self-cleans.

### 2.4 One-line answer (for a YC partner)
*"The registry has versioning, lifecycle, and reliability tracking today; the honest gap is
proactive drift detection against upstream APIs — which we close by running our existing
compatibility tests on a schedule and auto-deprecating capabilities that break."*

---

## Open follow-ups (captured, not scheduled)
- Convert founder outreach → real conversations (Pranay, Jithendra) before validation claims.
- Build scheduled compat tests → auto-deprecate (Roadmap 2.3 #1) when ready.
- Per-tenant capability isolation (multi-tenancy) — maintainability + security.
- Governance deny-policy demo (RefundTool) — proves the differentiator.
