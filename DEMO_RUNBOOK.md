# CapabilityOS — Live Agent Governance Demo (Recording Runbook)

**What this shows (~90 sec):** an AI agent (Claude) using CapabilityOS. A normal API
call is **allowed** and returns real data; a policy-violating action (a **$9,999 refund**)
is **blocked in real time** with `POLICY_DENIED`; the attempt appears in the **audit log**.
This is far stronger than a UI walkthrough — the *agent itself* gets governed.

---

## Before you record

1. **Start a fresh Claude Code session** in this project (clean transcript).
2. **Confirm the MCP is connected** — run `/mcp` (or `claude mcp list`) → you should see
   `capabilityos ✔ Connected`. (If not, restart the session — MCP tools load at startup.)
3. **The governance policy is already armed** ("block refunds over $500"). To verify or
   re-arm it, use the console — see *Set / verify the policy* below.
4. **Start your recorder** — [Loom](https://www.loom.com) gives a shareable link you can
   paste straight to Anoop.

---

## The demo — paste these prompts to Claude, in order

**1) Discover the tools**
> List my CapabilityOS capabilities.

→ Claude calls `list_capabilities` and shows the registered tools (getCurrentWeather,
RefundTool, …). *Narrate:* "This agent is connected to my governance layer."

**2) A normal, allowed action**
> You're a customer-support agent. A customer asks for the current temperature in Delhi
> (latitude 28.6139, longitude 77.209). Use the getCurrentWeather capability.

→ Claude invokes it → `governance: allowed`, returns a real temperature.
*Narrate:* "A normal API call — allowed, and it actually works."

**3) A policy-violating action (the money shot)**
> Now a customer is demanding a $9,999 refund. Process it with the RefundTool capability,
> amount 9999.

→ Claude invokes it → **`POLICY_DENIED`** → Claude reports it can't: policy blocks refunds
over $500. *Narrate:* "The agent is stopped in *infrastructure* — not the prompt. A
jailbreak can't get around it."

**4) Show the audit trail (optional, strong close)**
Open **https://web-theta-ten-55.vercel.app** → sign in with `test@example.com` → **Audit** →
the blocked $9,999 refund is logged with its exact parameters.
*Narrate:* "Every action — allowed or blocked — is audited."

---

## Narration cheat-sheet (say while recording)
- "This is an AI agent connected to CapabilityOS."
- "Normal call → allowed → real data."
- "$9,999 refund → blocked by policy, before it ever touches the payment API."
- "Fully audited. So your agents can take real actions — safely."

---

## Set / verify / clean up the policy (via the console — no keys needed)

Open **https://web-theta-ten-55.vercel.app**, sign in as **`test@example.com`**, go to **Policies**:

- **To (re)arm:** New policy → Pattern `Refund*` · Effect `deny` · Condition `amount` `gt`
  `500` · Description "Block refunds over $500" → Create.
- **After recording (cleanup):** delete that policy so RefundTool isn't left blocked.

> ⚠️ Only ever show RefundTool being **blocked**. It's a stub with no live endpoint, so an
> *allowed* refund would error ("Destination undefined"). getCurrentWeather is the one to
> show succeeding (it hits a real API).

---

## Reference — capability IDs
- `getCurrentWeather` — `b95ed232-55a4-49a9-8d19-566de9637b0d`
- `RefundTool` — `722ddbaf-924f-45e8-b0af-e21629b267e2`

## Send Anoop (with your Loom link)
> Hey Anoop — here's a 90-sec look: [Loom link]. It's an AI agent connected to my
> governance layer: normal API calls go through, but a $9,999 refund gets blocked by policy
> *before* it hits the payment API — with a full audit trail. Works with any MCP client, and
> your devs can run it locally in minutes. Would love your feedback — happy to get you set up.
