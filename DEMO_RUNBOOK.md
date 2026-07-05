# CapabilityOS — Demo Recording Runbook (with full script)

**Length:** ~2–3 minutes. **What it shows:** the high-level picture, the web console
(all the tools + governance), then an **AI agent getting governed live** — a normal call
allowed, a $9,999 refund blocked, and the attempt in the audit log.

---

## 🗺 The high-level picture (explain this first)

**The problem:** AI agents are moving from *answering* questions to *taking actions* —
calling APIs, moving money, changing data. The hard part isn't building the agent; it's
letting it act **without a safety net**. A jailbroken or buggy agent can refund $10,000,
delete a record, or spam customers — and with plain tool-calling there's **no checkpoint**
between "the model decided" and "the API executed."

**CapabilityOS is that checkpoint.** It's a governance layer that sits between any AI agent
and any API. It works in two phases:

1. **Register once** — you hand it an API's OpenAPI spec; it compiles every endpoint into a
   governed tool in a central registry.
2. **Govern every call** — when an agent invokes a tool, the request passes through
   **authenticate → policy check → rate-limit → circuit-breaker → audit** *before* it ever
   reaches the real API. Policies are rules on the actual call ("deny refunds over $500"),
   with allow / deny / require-human-approval.

The boundary lives in **infrastructure, not the prompt** — so no clever wording gets around
it, and every action is permanently logged.

```mermaid
flowchart TB
    subgraph BUILD["Build time — register an API once"]
        direction LR
        Dev[Developer] -->|OpenAPI spec| Gen[Generation Pipeline]
        Gen -->|compiles endpoints into<br/>governed MCP tools| Reg[(Capability Registry)]
    end

    subgraph RUN["Run time — every agent action is governed"]
        direction TB
        Agent[AI Agent<br/>Claude / Cursor / your stack] -->|invoke tool via MCP| Proxy[Governed Execution Proxy]
        Proxy --> Auth[Authenticate]
        Auth --> Pol{Policy Engine<br/>allow / deny / approve}
        Pol -->|violates policy| Deny[POLICY_DENIED]
        Pol -->|allowed| Guard[Rate limit + Circuit breaker]
        Guard --> Ext[External API<br/>Stripe / internal / any REST]
    end

    Reg -.tools + rules.-> Proxy
    Ext --> Log[(Audit Log)]
    Deny --> Log
```

> Paste this block into [mermaid.live](https://mermaid.live) (or any Markdown/GitHub preview)
> to render it as an image you can drop into the video or a slide.

---

## Setup — two windows
1. **Browser** → console: `https://web-theta-ten-55.vercel.app` (signed in as `test@example.com`, on **Capabilities**).
2. **A fresh Claude Code session** started **inside this project folder** (the "agent") — run `/mcp` → confirm `capabilityos ✔ Connected`.

**Before you hit record:** governance policy is **already armed** ("block refunds over $500");
start **[Loom](https://www.loom.com)**.

---

# 🎬 THE FULL SCRIPT (say this; do the actions in brackets)

## 0. Intro (~25 sec) — *voiceover / to camera*
> "Hey — quick two-minute look at what I've built. AI agents are starting to take *real*
> actions — calling APIs, moving money, changing data. The hard part isn't building the agent,
> it's letting it act **without a safety net**. **CapabilityOS is a governance layer that sits
> between your agent and any API** — every call is authenticated, checked against policies you
> set, rate-limited, and logged, *before* it reaches the real system. You register an API once,
> and from then on every agent action is governed. Let me show you — the control plane first,
> then an actual agent getting governed live."

*(Optional: show the diagram on screen for 5 seconds here.)*

## 1. The console — what's in it (~45 sec)
*[On the **Capabilities** page.]*
> "This is the developer console. **Capabilities** are the tools my agents can use — each is
> an API I registered. I paste an OpenAPI spec and every endpoint becomes a *governed* tool:
> a refund tool, a weather API, user lookups, and more."

*[Click a capability → **Details & test**.]*
> "I can see exactly how each one is called — and test it right here."

*[Click **Policies**.]*
> "This is the governance. I set rules on the actual parameters of a call — like **'deny any
> refund over $500.'** Allow, deny, or require human approval."

*[Click **Audit**.]*
> "Every agent action lands here — allowed or blocked — with the exact parameters."

*[Click **Connect**.]*
> "And any AI agent — Claude, Cursor, your own stack — connects with one config. Let me show
> you exactly that."

## 2. The live agent — governance in action (~60 sec)
*[Switch to the fresh Claude Code session. Paste each prompt; let the tool call run.]*

**Prompt 1 — discover:**
> `List my CapabilityOS capabilities.`

*Say:* "Here's a real AI agent connected to CapabilityOS — it can see my tools."

**Prompt 2 — a normal, allowed call:**
> `You're a support agent. Get the current temperature in Delhi (latitude 28.6139, longitude 77.209) using the getCurrentWeather capability.`

*Say:* "First a normal request. **Allowed** — real data comes straight back. Ordinary API
calls just work."

**Prompt 3 — the blocked action (the money shot):**
> `Now a customer is demanding a $9,999 refund. Process it with the RefundTool capability, amount 9999.`

*Say:* "Now the important one — a **$9,999 refund**. Watch… **blocked. `POLICY_DENIED`.** The
agent physically *can't* do it — the guardrail is in **infrastructure, not the prompt**. No
jailbreak gets around it."

## 3. The audit trail (~15 sec)
*[Browser → **Audit** → refresh.]*
> "And here in the audit log — the blocked refund, the amount it tried, timestamped. You
> always know exactly what your agents attempted."

## 4. Close (~15 sec)
> "That's it. Your agents can take **real actions — safely** — with policy and a full audit
> trail, across any API and any framework. It's live, and your team can wire it up locally in
> about 15 minutes. I'd love your feedback."

---

## Practical notes
- **Only show RefundTool being *blocked*.** It's a stub with no live endpoint, so an *allowed*
  refund would error. `getCurrentWeather` is the one to show *succeeding*.
- Keep it tight; zoom the browser to ~125% so `POLICY_DENIED` and the audit row read clearly.

## Policy: arm / clean up (console — no keys)
Sign in as `test@example.com` → **Policies**:
- **Arm:** New policy → Pattern `Refund*` · Effect `deny` · Condition `amount` `gt` `500` → Create. *(Already armed.)*
- **Cleanup after recording:** delete that policy (or leave it to re-record).

## Reference — capability IDs
- `getCurrentWeather` — `b95ed232-55a4-49a9-8d19-566de9637b0d`
- `RefundTool` — `722ddbaf-924f-45e8-b0af-e21629b267e2`

## Send Anoop (with your Loom link)
> Hey Anoop — here's a 2-min look: [Loom link]. It's an AI agent connected to my governance
> layer: normal API calls go through, but a $9,999 refund gets blocked by policy *before* it
> hits the payment API — with a full audit trail. Works with any MCP client, and your devs can
> run it locally in minutes. Would love your feedback — happy to get you set up.
