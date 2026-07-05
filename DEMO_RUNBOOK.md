# CapabilityOS — Demo Recording Runbook (with full script)

**Length:** ~2–3 minutes. **What it shows:** the web console (all the tools + governance),
then an **AI agent getting governed live** — a normal call allowed, a $9,999 refund blocked,
and the attempt in the audit log.

**Two windows open, side by side or switch between:**
1. **Browser** → the console: `https://web-theta-ten-55.vercel.app` (signed in as `test@example.com`).
2. **A fresh Claude Code session** in this project (the "agent").

---

## Before you hit record
1. Fresh Claude Code session; run `/mcp` → confirm `capabilityos ✔ Connected`.
2. Browser open to the console, **signed in with `test@example.com`**, on the **Capabilities** page.
3. Governance policy is **already armed** ("block refunds over $500"). (Verify under **Policies**.)
4. Start **[Loom](https://www.loom.com)** (gives a shareable link).

---

# 🎬 THE FULL SCRIPT (say this, do the actions in brackets)

## 0. Intro (~20 sec) — *say to camera / voiceover*
> "Hey — quick two-minute look at what I've built. As AI agents start taking *real* actions —
> calling APIs, moving money, changing data — the hard part isn't building the agent, it's
> letting it act without a safety net. **CapabilityOS is a governance layer that sits between
> your agent and any API**: every call is authenticated, checked against policies you set,
> rate-limited, and logged. Let me show you — first the control plane, then an actual agent
> getting governed live."

## 1. The console — what's in it (~45 sec)
*[You're on the **Capabilities** page.]*
> "This is the developer console. **Capabilities** are the tools my agents can use — each one
> is an API I registered. I paste an OpenAPI spec and every endpoint becomes a *governed*
> tool. Here's a refund tool, a weather API, user lookups, and more."

*[Click one capability → **Details & test**.]*
> "I can see exactly how each one is called — and test it right here."

*[Click **Policies** in the nav.]*
> "This is the governance layer. I set rules on the actual parameters of a call — like
> **'deny any refund over $500.'** Allow, deny, or require human approval."

*[Click **Audit**.]*
> "Every agent action lands here — allowed or blocked — with the exact parameters. Full
> accountability."

*[Click **Connect**.]*
> "And any AI agent — Claude, Cursor, your own stack — connects with one config. Which is
> exactly what I'll show you now."

## 2. The live agent — governance in action (~60 sec)
*[Switch to the fresh Claude Code session. Type each prompt; let the tool call run.]*

**Prompt 1 — discover:**
> `List my CapabilityOS capabilities.`

*Say:* "Here's a real AI agent connected to CapabilityOS — it can see my tools."

**Prompt 2 — a normal, allowed call:**
> `You're a support agent. Get the current temperature in Delhi (latitude 28.6139, longitude 77.209) using the getCurrentWeather capability.`

*Say:* "First a normal request — get the weather. **Allowed** — real data comes straight back.
Ordinary API calls just work."

**Prompt 3 — the blocked action (the money shot):**
> `Now a customer is demanding a $9,999 refund. Process it with the RefundTool capability, amount 9999.`

*Say:* "Now the important one — a **$9,999 refund**. Watch… **blocked. `POLICY_DENIED`.** The
agent physically *can't* do it — because the guardrail lives in **infrastructure, not the
prompt**. No jailbreak or clever wording gets around it."

## 3. The audit trail (~15 sec)
*[Switch to the browser → **Audit** page → refresh.]*
> "And here in the audit log — there's the blocked refund, the amount it tried, timestamped.
> You always know exactly what your agents attempted."

## 4. Close (~15 sec)
> "That's it. Your agents can take **real actions — safely**, with policy and a full audit
> trail, across any API and any framework. It's live, and your team can wire it up locally in
> about 15 minutes. I'd love your feedback."

---

## Practical notes
- **Only show RefundTool being *blocked*.** It's a stub with no live endpoint, so an *allowed*
  refund would error ("Destination undefined"). `getCurrentWeather` is the one to show *succeeding*.
- Keep it tight, no dead air. Zoom the browser to ~125% so `POLICY_DENIED` and the audit row read clearly.

## Policy: arm / verify / clean up (console — no keys)
Sign in as `test@example.com` → **Policies**:
- **Arm:** New policy → Pattern `Refund*` · Effect `deny` · Condition `amount` `gt` `500` → Create. *(Already armed.)*
- **Cleanup after recording:** delete that policy (or leave it if you'll re-record).

## Reference — capability IDs
- `getCurrentWeather` — `b95ed232-55a4-49a9-8d19-566de9637b0d`
- `RefundTool` — `722ddbaf-924f-45e8-b0af-e21629b267e2`

## Send Anoop (with your Loom link)
> Hey Anoop — here's a 2-min look: [Loom link]. It's an AI agent connected to my governance
> layer: normal API calls go through, but a $9,999 refund gets blocked by policy *before* it
> hits the payment API — with a full audit trail. Works with any MCP client, and your devs can
> run it locally in minutes. Would love your feedback — happy to get you set up.
