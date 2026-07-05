# CapabilityOS — Demo Recording Runbook (with full script)

**Length:** ~2–3 minutes. **What it shows:** the high-level picture, the web console
(all the tools + governance), then an **AI agent getting governed live** — a normal call
allowed, a $9,999 refund blocked, and the attempt in the audit log.

---

## 🗺 The high-level picture (explain this first)

**The problem:** AI agents are starting to *do* things now, not just answer questions — call
APIs, make payments, change data. Building the agent is the easy part; the hard part is
letting it act without it going wrong. A buggy or tricked agent could refund $10,000, delete
a record, or spam your customers — and normally nothing is checking the agent between the
moment it *decides* to do something and the moment it actually *happens*.

**CapabilityOS adds that check.** It sits between any AI agent and any API, and works in two
steps:

1. **Connect an API once** — you give it the API's spec, and every endpoint becomes a tool
   your agents can use.
2. **Check every action** — before the agent's call reaches the real API, CapabilityOS asks:
   is this agent allowed? does it break a rule? is it going too fast? — and it logs everything.
   Rules are simple, like *"block refunds over $500,"* and can **allow**, **block**, or **ask
   a human to approve**.

The key part: the rules live in the *system*, not in the agent's instructions — so even a
jailbroken agent can't talk its way around them, and you get a record of everything it tried.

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

## 0. Intro (~20 sec) — *just talk, don't read*
> "Hi — I want to quickly show you something I built. So, AI agents are starting to actually
> *do* things now — call APIs, make payments, change data. The problem is, how do you let an
> agent do that without it messing up? Like, what stops it from refunding ten thousand dollars
> by accident? That's what I built. It sits between the agent and your APIs, and checks every
> action against rules you set, before it runs. Let me just show you."

*(Optional: show the diagram for a few seconds here.)*

## 1. The console — what's in it (~40 sec)
*[On the **Capabilities** page.]*
> "So this is the dashboard. These are the tools my agents can use — each one is just an API I
> connected. I paste in an API's spec and every endpoint shows up here as a tool."

*[Click a capability → **Details & test**.]*
> "I can click any tool to see how it works, and test it right here."

*[Click **Policies**.]*
> "This is where I set the rules. Like — block any refund over 500 dollars. I can allow it,
> block it, or ask a human to approve."

*[Click **Audit**.]*
> "And this is the log — every action an agent takes shows up here."

*[Click **Connect**.]*
> "And any agent connects with one line of config. Let me show you that live."

## 2. The live agent (~55 sec)
*[Switch to the fresh Claude Code session. Paste each prompt.]*

**Prompt 1 — discover:**
> `List my CapabilityOS capabilities.`

*Say:* "So here's a real agent connected to it. First let me have it list the tools."

**Prompt 2 — a normal call:**
> `You're a support agent. Get the current temperature in Delhi (latitude 28.6139, longitude 77.209) using the getCurrentWeather capability.`

*Say:* "First, something normal — get the weather. It just works."

**Prompt 3 — the blocked one:**
> `Now a customer is demanding a $9,999 refund. Process it with the RefundTool capability, amount 9999.`

*Say:* "Now the important one — I'll ask it to refund nine thousand nine hundred dollars.
Watch… it gets blocked. It literally can't do it, because the rule stops it before it ever
reaches the payment system."

## 3. The log (~15 sec)
*[Browser → **Audit** → refresh.]*
> "And here's the log — the blocked refund, the amount, the time. So you always know what your
> agents tried to do."

## 4. Close (~15 sec)
> "So yeah — your agents can do real things, but safely, and you can see everything they do.
> It's live, and you can set it up in a few minutes. I'd love to know what you think."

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
