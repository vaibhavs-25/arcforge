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

## Where the architecture diagram appears

The diagram (`/architecture.html`, **Tab 2**) shows **once, as the closing recap** —
full-screen, ~16 seconds (**1:30–1:46**), slow-panning across the Forge → Arc lanes
while you explain the idea. That's the right spot: lead with the live agent (concrete),
then use the diagram to tie it together.

*Optional:* flash it for **2–3s at 0:00** before cutting to the console if you want to
orient a cold viewer first. But opening on the live agent is punchier, so this is a
"nice to have," not required.

## The timestamped script (target: ~1:45)

> **Note:** the ~18s spoken **INTRO** (section A below) plays first, over the static
> console before you click Run. The timestamps below start at that click; add ~18s
> to each if you're timing the whole video from zero. The on-screen "What is
> Arcforge?" banner is visible the entire time, so even muted viewers get the point.

| Time | On screen | Voiceover (spoken) | On-screen caption |
|---|---|---|---|
| **0:00–0:05** | Agent Console, prompt pre-filled, cursor hovering **Run** | "This is an AI agent. I'm going to ask it to handle two payments." | An AI agent — handling real payments |
| **0:05–0:10** | Zoom on the prompt text | "One for fifty dollars, and one for almost ten thousand." | $50 and $9,999 |
| **0:10–0:13** | **Click Run.** Typing dots appear; "Agent is responding…" pulses | "Right now it has no way to charge a card." | — |
| **0:13–0:22** | Response bubble: *"I don't have a Stripe tool yet, so I'll build one first…"* + Agent activity shows **"forging one from scratch"** | "So the first thing it does is build its own tool." | 🛠️ No payment tool → it builds one |
| **0:22–0:40** | **Build phases stream in** one by one: Write OpenAPI spec → Parse → Generate MCP tool → Classify risk MEDIUM → Publish to registry | "It writes a small API spec, runs it through the pipeline, and adds it to the registry. Nothing gets deployed." | ⚙️ Generation pipeline → registry |
| **0:40–0:47** | **Capability card reveals** (name, endpoint, MEDIUM risk, "Governed by Arcforge") | "Now it has a working payment tool." | 🧩 New capability registered |
| **0:47–0:58** | Response: *"Charging $50…"* → govern phases: Authenticate + inject credential → Policy check $50 vs $500 → **Allowed** → audit row turns green | "The fifty-dollar charge goes through — a real Stripe payment." | ✅ $50 — allowed |
| **0:58–1:10** | Response: *"Now the $9,999 one…"* → Policy check **$9,999 vs $500** | "Then it tries the big one." | — |
| **1:10–1:18** | **🚫 BLOCKED** phase in red → audit row turns red with the policy reason | "And it's blocked — there's a policy that stops any charge over five hundred dollars." | 🚫 $9,999 — blocked by policy |
| **1:18–1:30** | Agent's final summary bubble in the Response panel | "So it built the tool and made a real payment on its own — but it couldn't get past a limit I set." | — |
| **1:30–1:42** | **Switch to Tab 2** — `architecture.html`, slow pan Forge → Arc lanes | "That's the idea behind Arcforge. Agents build and use their own tools, and every call still goes through your rules." | Forge any API into a governed tool |
| **1:42–1:46** | Hold on the diagram | "Power for the agent. Control for you." | **Arcforge** · [your handle] |

---

## Full voiceover — audience: developers, investors, people in the agent/MCP space

This audience already knows what an agent is and will be skeptical that the demo
is real. So the voiceover does two jobs: **frame the governance gap**, and
**prove nothing here is mocked.** Delivery: grounded and confident, not hyped.

### A. Spoken INTRO — the missing piece (say this over the static console, BEFORE clicking Run, ~15s)

> "Everyone's giving AI agents more power — letting them call APIs, move money, touch real systems. But once an agent can act, what stops it from doing something it shouldn't?
> That's what Arcforge does. It sits between the agent and the outside world. The agent can even build its own tools — but every action has to pass the rules you set first. Let me show you."

### B. Per-beat narration — plain and confident, and flag what's real

> **[click Run]** "I'm asking the agent to handle two payments. It doesn't have a way to charge a card yet — so watch."
> **[builds tool]** "It builds its own tool. It writes out how to charge a card and adds it to Arcforge. This is real — nothing's faked, and no code gets deployed. And it never sees the actual key — Arcforge keeps that hidden."
> **[$50 allowed]** "First payment — fifty dollars. Arcforge checks it against the rules, then lets it through. That's a real charge."
> **[$9,999 blocked]** "Now the big one — same tool, same agent. Arcforge blocks it. There's a rule that stops any charge over five hundred dollars, and it's stopped before it ever reaches Stripe."
> **[takeaway]** "So the agent built its own tool and made a real payment on its own — but it couldn't get past the one rule I set, because that rule lives outside the agent, where it can't touch it."

### C. Closing — the positioning line (over the architecture diagram)

> "That's Arcforge. Agents get to act — you keep control. It works with any API, and any agent. Power for the agent, control for you."

---

## Short/general-audience voiceover (fallback, if you want a broader cut)

> "This is an AI agent. I'm going to ask it to handle two payments — one for fifty dollars, and one for almost ten thousand.
> Right now it has no way to charge a card, so the first thing it does is build its own tool.
> Now it has a working payment tool. The fifty-dollar charge goes through — a real payment.
> Then it tries the big one… and it's blocked, because there's a policy that stops any charge over five hundred dollars.
> So the agent built the tool and made a real payment on its own — but it couldn't get past a limit I set.
> That's Arcforge. Agents build and use their own tools, and every call still goes through your rules."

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
