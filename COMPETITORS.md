# CapabilityOS — Competitive Landscape

> Internal strategy notes. Compiled 2026-07-04 from current web research.
> Companion to `PRODUCT_STRATEGY_NOTES.md`.

---

## TL;DR

The "governed tool access for AI agents" space is **hot, well-funded, and now includes
AWS itself.** The single most important fact for your strategy:

> **AWS Bedrock AgentCore *Policy* went GA in March 2026.** It intercepts agent→tool
> traffic and evaluates every request against policies (allow/deny/validate) *before*
> the tool runs — authored in natural language, compiled to Cedar, operating outside
> agent code, attached to AgentCore Gateway. **That is essentially CapabilityOS's core
> value proposition, shipped as a managed AWS service in 13 regions.**

Any YC partner will ask *"why not just use AgentCore Policy / Composio?"* — you need a
crisp answer (see §7). Your defensible wedge is **neutrality + all-in-one + trust**, not
"we invented governed tool calls."

---

## Market map

| Layer | Players | Crowding |
|---|---|---|
| Cloud platform (host + govern) | **AWS AgentCore**, Google (Gemini Enterprise Agent Platform), Microsoft | Highest strategic threat |
| Integration catalogs (API→tools) | **Composio**, **Arcade**, Nango, Merge | Very crowded, commoditizing |
| Agent authorization / identity | **WorkOS FGA**, Arcade | Growing fast |
| Policy-engine primitives (DIY) | **Cedar**, Cerbos, Oso, OPA, Permit.io | The "build it yourself" path |
| Agent security posture / governance | **Zenity**, Prompt Security | Enterprise/regulated |

---

## 1. AWS Bedrock AgentCore — the primary threat

The most dangerous competitor because it's **your potential host *and* a direct competitor.**
- **Gateway** — fully-managed AI gateway; single secure entry point for agent traffic;
  turns **OpenAPI / Smithy / Lambda** into tools; both ingress + egress auth.
- **Identity** — agent workload identities, credential management, audit trails.
- **Policy (GA March 2026)** — per-request allow/deny/validate, natural-language → Cedar,
  outside agent code, attached to Gateway.
- **Runtime** — serverless hosting for MCP servers/agents.

**Overlap with CapabilityOS:** ~90% of the concept (generate tools from OpenAPI + govern
invocations + audit). **Their weakness:** AWS lock-in (Bedrock/Cedar/AWS-only), enterprise
complexity, not framework-neutral, no self-serve "any developer" onboarding story.

## 1b. Anthropic / Stainless — the generation layer is being absorbed

Anthropic **acquired Stainless on 18 May 2026** — the compiler that turns API specs into
SDKs *and* **MCP servers** (behind the official SDKs of Anthropic, OpenAI, Gemini, Llama).
Anthropic bought the "last mile" of agent connectivity.

**Why it matters:** the MCP creator itself now owns best-in-class **spec → MCP-server
generation** — exactly CapabilityOS's generation pipeline. Combined with AWS AgentCore
Gateway and Composio, this is the third signal that **"turn APIs into MCP tools" is
commoditizing to zero.** Assume high-quality generation becomes free/native. Do **not**
build the pitch on generation — build it on the **governance + audit layer above the tools.**

## 2. Composio — the integration-catalog leader (and a cautionary tale)

- **Scale:** ~$79.6M raised, 900+ integrations, 100k+ developers, a Universal MCP Gateway.
  Pricing $0 (20k calls) → $29 (200k) → $229/mo (2M).
- **Positioning:** breadth + speed to first tool call; prototyping-friendly.
- **Weakness / opportunity for you:** **security.** 3 disclosed CVEs (incl. a 9.8 auth
  bypass) and a **May 2026 breach that exfiltrated thousands of customer API keys + GitHub
  OAuth tokens**, forcing a partial shutdown. Their auth model lacks true OAuth delegation
  and per-tenant authorization.
  → This is a **positioning gift**: "governed, auditable, no shared-key exfiltration" is
  exactly the trust angle Composio just failed on. (Caveat: CapabilityOS must actually be
  secure — we fixed real leaks this week; keep that bar high.)

## 3. Arcade.dev — the closest philosophical competitor

- **Thesis:** "agent tool calling is fundamentally an *authorization* problem" — solved via
  **OAuth delegation** (per-user scoped execution), not bot tokens/service accounts.
- **Scope:** ~112 first-party integrations (early 2026); no public CVEs.
- **Positioning:** teams deploying **multi-user agents into regulated production** land here.
- **Overlap:** your governance/least-privilege angle. **Their gap vs. you:** narrower
  (auth-first, smaller catalog); less emphasis on ABAC-on-parameters (`amount > 500`),
  generation pipeline, and a unified registry+audit.

## 4. WorkOS FGA — the authorization layer

- **What:** Fine-Grained Authorization for agents (launched ~Apr 2026) — resource-scoped,
  hierarchical RBAC+ABAC, agent credentials, least privilege; integrates with AuthKit/SSO.
- **Overlap:** your RBAC+ABAC policy model. **Their gap:** it's an authZ **API/library**,
  not an inline tool-**invocation** gateway — no API→MCP generation, no execution proxy,
  no capability registry. Complementary as much as competitive (you could even use FGA).

## 5. Policy-engine primitives — the "build it yourself" alternative

**Cedar** (AWS), **Cerbos**, **Oso**, **OPA**, **Permit.io**. These are the components a
team would assemble to build CapabilityOS's policy layer themselves. Cerbos/Permit.io
already ship MCP integration patterns; AWS AgentCore Policy is built on Cedar.
- **Threat:** a capable team can DIY policy with these + a proxy.
- **Your answer:** you provide the *whole* governed path (auth → policy → generate → invoke
  → audit) as a product, not primitives to wire together.

## 6. Zenity — agent security posture / governance

- **Scale:** ~$59.5M raised; Gartner "Cool Vendor in Agentic AI Trust, Risk & Security"
  (2025); AWS Marketplace + AgentCore integration; public-sector distribution (Carahsoft).
- **Focus:** defense-in-depth — agent **discovery, posture management, detection, response**
  across SaaS/cloud. More "security monitoring & threat protection" than inline
  invocation-time policy. **Different buyer** (security/CISO) than yours (dev/platform).

---

## 7. The questions a YC partner *will* ask — and your answers

**"Why not just use AWS AgentCore Policy?"**
→ Neutrality. AgentCore locks you to AWS/Bedrock/Cedar. CapabilityOS is a **cloud- and
framework-neutral** control plane — run against any model, any framework, any MCP client,
no Bedrock dependency. (And a self-serve developer onboarding AWS doesn't offer.)

**"Why not Composio / Arcade?"**
→ They're integration catalogs; governance is secondary (Composio's breach shows it).
CapabilityOS is **governance-first**: ABAC policy on the *actual call parameters*, approval
gates, fail-closed enforcement, and a complete audit trail — as the core, not an add-on.

**"Why not WorkOS FGA + a proxy you build?"**
→ That's assembling primitives. We ship the **entire governed invocation path** —
OpenAPI→MCP generation, registry, policy, execution proxy, audit — as one product.

**"What stops AWS/Composio from crushing you?"**
→ The honest answer today is *nothing structural yet* — which is why the wedge must be
**sharp**: pick neutrality + a vertical (e.g. **fintech/payments agents**, where
amount-based policy + compliance-grade audit is a concrete, defensible need) rather than
competing as a general horizontal platform.

---

## 8. How CapabilityOS wins (honest differentiation)

**Reality check:** head-to-head, we are *not* "better" than AWS or Anthropic — they have
more money, distribution, and shipped product. A startup never wins by being a smaller
version of a giant. We win by being **better for a specific customer they underserve.**
Today this is a **bet**, not a moat — it becomes true only via a narrow wedge + validation.

**Four genuine edges (for the right customer):**

1. **Neutrality — strongest, most structural.** AgentCore locks you to AWS/Bedrock/Cedar;
   Anthropic to Claude; Composio to its catalog. CapabilityOS is **cloud-, model-, and
   framework-neutral** — govern an agent on OpenAI/Gemini/Claude, on AWS/GCP/on-prem, in
   any framework. AWS *structurally cannot* be neutral. That's an advantage they can't copy.

2. **Governance on the *action*, not just the *identity*.** Arcade/WorkOS answer "*who* can
   call this"; Composio/Stainless answer "*how do I connect* it." CapabilityOS answers
   "*what is this specific call allowed to do*" — ABAC on the actual parameters
   (`amount > 500` → deny) + approval gates + full audit. Deeper than access control.

3. **Self-serve + all-in-one for small teams.** AgentCore is enterprise-complex; WorkOS +
   Cerbos + a proxy is a project. We give a solo dev **register → connect → govern** in
   minutes. Giants optimize for enterprises; the startup/mid-market segment is open.

4. **Trust — situational.** Post-Composio breach, "governed, auditable, no key
   exfiltration" is a real wedge — **only if our own security is genuinely tight.**

**The wedge (how a startup beats a horizontal giant): go vertical.**
Strongest candidate: **fintech / payments agents.** There, amount-based policy + immutable
audit is a *compliance requirement*, buyers distrust single-cloud lock-in, and a
Composio-style breach is an existential fear. Own "the governance & audit layer for AI
agents that touch money," then expand.

**YC-ready framing:**
> "AWS and Anthropic are commoditizing tool *generation* and offering *cloud-locked*
> governance. We're the **neutral, all-in-one governance-and-audit layer** for agents that
> take real actions — starting with **payments agents**, where amount-level policy and
> compliance-grade audit are non-negotiable and nobody wants to bet that on a single cloud."

**What makes "better" true (do, don't claim):** (a) nail the vertical wedge; (b) onboard
paying design partners for validation we don't yet have; (c) keep security genuinely tight.

## Strategic implications
1. **Do not** pitch "governed tool access" as novel — AWS/Arcade/WorkOS are there.
2. **Lead with neutrality + all-in-one + trust**; consider a **vertical wedge** (payments)
   for a defensible beachhead.
3. **Weaponize the trust narrative** (post-Composio breach) — but only if CapabilityOS's
   own security is genuinely tight.
4. **Complement, don't fight, identity players** (WorkOS/Arcade) where possible.

---

## Sources
- Composio — [funding/features](https://www.extruct.ai/hub/composio-dev-funding/), [Composio vs Arcade (security incidents)](https://www.v12labs.io/blog/2026-06-16-ai-agent-tool-authentication-composio-arcade)
- Arcade — [Arcade vs Composio](https://www.arcade.dev/compare/arcade-vs-composio/)
- Zenity — [Series B / platform](https://zenity.io/platform), [Intel Capital $38M](https://www.intelcapital.com/zenity-raises-38m-series-b-funding-round-to-secure-ai-and-low-code-apps/)
- AWS AgentCore — [Policy GA](https://aws.amazon.com/about-aws/whats-new/2026/03/policy-amazon-bedrock-agentcore-generally-available/), [Gateway](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway.html), [Policy blog](https://aws.amazon.com/blogs/machine-learning/secure-ai-agents-with-policy-in-amazon-bedrock-agentcore/)
- WorkOS FGA — [Authorization layer for AI agents](https://workos.com/blog/agents-need-authorization-not-just-authentication)
- Policy engines — [Cerbos agentic authorization](https://www.cerbos.dev/features-benefits-and-use-cases/agentic-authorization), [OPA vs Cedar vs Zanzibar](https://www.osohq.com/learn/opa-vs-cedar-vs-zanzibar)
