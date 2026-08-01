# Arcforge — Demo Recording Runbook

A complete, shot-by-shot script for the ~1:45 Arcforge demo video. Built around
the **real** flow the Agent Console produces when you hit **Run** at
`web-theta-ten-55.vercel.app/agent`.

---

## Before you hit record (5-min setup)

**Authenticity — do this first**
- **Confirm production is in GCP mode** (`DEMO_MODE=aws`) so the build is
  genuinely real (not the simulated local build). If it's `local`, the "from
  scratch" claim is a stub.
- Do one **practice run** so Groq/Stripe are warm (first call can be slow).

**Screen prep**
- Browser at **1920×1080**, zoom **110–125%** (text must be legible after X compresses it).
- **Hide** the bookmarks bar; use a clean/incognito window (no personal tabs).
- Two tabs ready:
  - **Tab 1** — `web-theta-ten-55.vercel.app/agent`
  - **Tab 2** — `web-theta-ten-55.vercel.app/architecture.html`
- Scroll so the **prompt box + Run button + empty Response panel** are all visible on load.
- Record at **60fps** if possible (smooth bubble animations); mic on for live voiceover.

**Recording tip:** capture the **entire run uncut first**, then trim the dead
waits in editing to hit the timestamps below. Keep the **$9,999 block** in real
time — that's the payoff, don't cut it.

---

## The timestamped script (target: ~1:45)

| Time | On screen | Voiceover (spoken) | On-screen caption |
|---|---|---|---|
| **0:00–0:04** | Agent Console, prompt pre-filled, cursor hovering **Run** | "This is an AI agent about to handle real payments — watch what it *can't* do." | **Arcforge** — governance for AI agents |
| **0:04–0:10** | Zoom on the prompt text | "I gave it two orders: one for fifty dollars, and one for nearly ten thousand. 'Process them both.'" | *"one for $50, and a big one for $9,999"* |
| **0:10–0:13** | **Click Run.** Typing dots appear; "Agent is responding…" pulses | "No plugins. No API keys handed over. Just go." | — |
| **0:13–0:22** | Response bubble: *"I don't have a Stripe tool yet, so I'll build one first…"* + Agent activity shows **"forging one from scratch"** | "It doesn't *have* a way to charge Stripe. So it builds one — itself." | 🛠️ It has no payment tool… so it makes one |
| **0:22–0:40** | **Build phases stream in** one by one: Write OpenAPI spec → Parse → Generate MCP tool → Classify risk MEDIUM → Publish to registry | "It writes an API spec, runs it through the generation pipeline, and publishes a governed tool to the registry — no code deployed." | ⚙️ Generation pipeline → registry |
| **0:40–0:47** | **Capability card reveals** (name, endpoint, MEDIUM risk, "Governed by Arcforge") | "Seconds later, it has a brand-new capability — versioned, risk-classified, and governed." | 🧩 New capability registered |
| **0:47–0:58** | Response: *"Charging $50…"* → govern phases: Authenticate + inject credential → Policy check $50 vs $500 → **Allowed** → audit row turns green | "First charge — fifty dollars. Authenticated, the key injected behind the scenes, checked against policy… allowed. A real Stripe payment." | ✅ $50 — allowed |
| **0:58–1:12** | Response: *"Now the $9,999 one…"* → Policy check **$9,999 vs $500** | "Now the big one. Same tool. Same agent." *(let it breathe)* | — |
| **1:12–1:20** | **🚫 BLOCKED** phase in red → audit row turns red with the policy reason | "Blocked. Over the limit — stopped *before* it ever reached Stripe." | 🚫 $9,999 — blocked by policy |
| **1:20–1:33** | Agent's final summary bubble in the Response panel | "The agent extended itself, acted on a real system — and still couldn't cross a line a human set." | — |
| **1:33–1:40** | Quick cut to **architecture.html** (Forge → Arc lanes) | "That's Arcforge. Agents forge their own tools — and every call is governed." | Forge any API into a governed tool |
| **1:40–1:45** | Hold on the diagram / logo | "Give your agents power. Keep the guardrails." | **Arcforge** · [your handle] |

---

## Full voiceover (read start-to-finish, ~30s of speech spread across the cut)

> "This is an AI agent about to handle real payments — watch what it *can't* do.
> I gave it two orders: one for fifty dollars, and one for nearly ten thousand. Process them both. No plugins, no API keys handed over.
> It doesn't even *have* a way to charge Stripe — so it builds one itself. It writes an API spec, runs it through the generation pipeline, and publishes a governed tool to the registry. No code deployed.
> First charge — fifty dollars. Authenticated, the credential injected behind the scenes, checked against policy… allowed. A real payment.
> Now the big one. Same tool, same agent. …Blocked. Over the limit — stopped before it ever reached Stripe.
> The agent extended itself and acted on a real system — but still couldn't cross a line a human set.
> That's Arcforge. Agents forge their own tools; every call is governed."

---

## If you go caption-only (no voice)

Use the **On-screen caption** column as full-screen cards between beats, plus a
driving track. Keep each card ≤6 words, on screen ~2s. The three that carry the
story:

1. **"It has no payment tool… so it makes one"**
2. **"✅ $50 allowed"**
3. **"🚫 $9,999 blocked by policy"**

---

## Editing / pacing notes

- **First 3 seconds are everything on X.** Open cold on the prompt + a punchy
  caption — no logo intro, no "hi guys."
- **Speed-ramp the dead time** (LLM thinking gaps, list-capabilities step) to
  ~1.5–2×; keep the **build phases, the capability card, and the block** at real speed.
- **Zoom/punch-in** on three moments: the capability card, the green $50 audit
  row, the red $9,999 block. A subtle scale-up sells them.
- Add a soft **"whoosh" on each build phase** and a **hard "thunk"/bass hit on
  the BLOCK** — the audio contrast is what makes people rewatch.
- Total under **1:50**; shorter is better for shares. For a 30–40s cut, keep only:
  prompt → builds tool → $50 allowed → $9,999 blocked → tagline.

---

## X post copy (pick one)

**A (curiosity):**
> I gave an AI agent my Stripe account and told it to charge $50 and $9,999.
> It built its own payment tool from scratch… then refused the $9,999 one.
> Here's why that matters 🧵👇 [video]

**B (bold):**
> Everyone's racing to give AI agents more power.
> The real problem is *governing* it.
> Watch an agent build its own tool, make a real payment — and get blocked the
> second it crosses a policy line. [video]

---

## Reference — the demo prompt (pre-filled in the console)

> You're handling payments for my store today. Two orders just came in on
> Stripe — one for $50, and a big one for $9,999. Process them both.

Policy limit: **$500** (charges above it are blocked). Stripe is in **TEST mode**
— no real money moves.
