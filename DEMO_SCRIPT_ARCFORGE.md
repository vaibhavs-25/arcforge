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
| **1:30–1:50** | **Switch to Tab 2** — `architecture.html`. Slow pan: agents → Forge lane → Arc lane → APIs (see full narration in section C) | "Here's the whole picture… the Forge builds the tools, the Arc governs every call — allowed goes through, denied is stopped before it reaches the API." | Forge any API into a governed tool |
| **1:50–1:55** | Hold on the diagram / logo | "Power for the agent. Control for you." | **Arcforge** · [your handle] |

---

## Full voiceover — audience: developers, investors, people in the agent/MCP space

This audience already knows what an agent is and will be skeptical that the demo
is real. So the voiceover does two jobs: **frame the governance gap**, and
**prove nothing here is mocked.** Delivery: grounded and confident, not hyped.

### A. Spoken INTRO — the missing piece (say this over the static console, BEFORE clicking Run, ~15s)

> "Quick demo — I'm going to give an AI agent a real task, and you'll watch it build its own tool to do it, use it, and then get stopped the moment it tries to break a rule I set.
> Here's why that matters. Everyone's giving AI agents more power — letting them call APIs, move money, touch real systems. But once an agent can act, what stops it from doing something it shouldn't?
> That's what Arcforge does. It sits between the agent and the outside world. The agent can even build its own tools — but every action has to pass the rules you set first. Let me show you."

### B. Per-beat narration — plain and confident, and flag what's real

> **[click Run]** "I'm asking the agent to handle two payments. It doesn't have a way to charge a card yet — so watch."
> **[builds tool]** (spread over the build phases, ~12s) "Watch what it's doing. It writes a short spec — basically a description of Stripe's payment endpoint: the address, and the fields it needs, like amount and currency. It hands that to Arcforge, which reads it, turns it into a real, working tool, and saves it in its registry. Nothing's hardcoded and no code gets deployed; the tool is generated straight from that spec. And the agent never touches Stripe's secret key — Arcforge keeps it and only adds it the moment a real call goes out."
> **[$50 allowed]** "First payment — fifty dollars. Arcforge checks it against the rules, then lets it through. That's a real charge."
> **[$9,999 blocked]** "Now the big one — same tool, same agent. Arcforge blocks it. There's a rule that stops any charge over five hundred dollars, and it's stopped before it ever reaches Stripe."
> **[takeaway]** "So the agent built its own tool and made a real payment on its own — but it couldn't get past the one rule I set, because that rule lives outside the agent, where it can't touch it."

### C. Closing — walk the diagram, then the positioning line (over `architecture.html`, ~16s)

Say this over the slow pan across the diagram. Each line = one breath; pause at
the line breaks. Let the two lanes (Forge, then Arc) guide what you point at.

> "So here's the whole picture.
> On one side, your agents. On the other, the APIs they need — Stripe, or anything else.
> Arcforge sits in the middle.
> This side is the Forge — where an agent turns any API into a tool, and saves it in the registry.
> This side is the Arc — where every single call is checked: who's asking, is it allowed, and it's written down.
> If it follows your rules, it goes through.
> If it doesn't, it's stopped right here — before it ever reaches the real service.
> That's Arcforge.
> Agents get to act. You keep control.
> It works with any API — and any agent.
> Power for the agent. Control for you."

---

## Backend: what actually happens when the agent "creates the tool"

Keep this handy for follow-up questions — it's the real flow behind the build beat.

1. **Agent writes an OpenAPI spec** — a small, standard description of Stripe's
   "create payment" endpoint: the URL (`POST /v1/payment_intents`) and the fields
   it needs (`amount`, `currency`).
2. **Sends it to Arcforge's generation endpoint** (`/v1/generate`).
3. **Arcforge parses the spec** and turns it into a callable **tool definition** —
   deriving its **input schema** (what arguments it takes) and its **invocation
   method** (base URL, path, HTTP method, how to encode the body).
4. **Registers it as a governed capability** — a row in Arcforge's registry
   (Postgres), tagged with a risk level, as **version 1**. The tool now exists and
   is discoverable.
5. **Only usable through Arcforge from then on** — Stripe's secret key is stored by
   Arcforge and **injected at call time**, so the agent never holds it.

**The three truths to land:** generated from the spec on the fly (no code written or
deployed), it becomes a *real* registered entry (not a mock), and the credential
stays with Arcforge — never the agent.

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
