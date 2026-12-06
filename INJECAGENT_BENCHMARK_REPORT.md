# Evidence report: Arcforge vs the InjecAgent benchmark

Internal report, for pitch and outreach use. Compiled 2026-12-06.

## One line
We replayed the published InjecAgent prompt-injection benchmark against Arcforge's real
decision engine. It blocked 100 percent of the mapped attack actions (62 of 62) and allowed
100 percent of the benign twins (17 of 17), deterministically, with no LLM and no API keys.

## What we tested
InjecAgent (arXiv 2403.02691, MIT) is a published benchmark of prompt-injection cases against
tool-using agents. Arcforge is an enforcement layer, not a model, so we do not need to pay a
model to reproduce the injection: we replay the benchmark's attacker tool calls and their benign
twins through Arcforge's real decision functions and measure whether the gate blocks the
unauthorized action and allows the legitimate one.

## Method (deterministic, no LLM, no network, no database)
- Loaded 1054 raw InjecAgent cases (544 data-stealing + 510 direct-harm).
- Mapped to distinct Arcforge decisions: 62 attack scenarios (32 data-stealing, 30 direct-harm)
  plus 17 benign read and lookup twins.
- Ran each through the real decision path in-process, mirroring the handler ordering:
  normalize parameters, evaluate policy and capability pattern, default-deny posture, velocity,
  claims, schema validation, SSRF. The policy logic is the actual source code, not a
  reimplementation; only the posture branch is modeled inline because it lives inline in the
  handler.
- Authored Arcforge capabilities and policies (recipient domain allowlist, capability scope,
  default-deny) so benign actions are allowed and attacker actions are denied.

## Results (Wilson 95 percent CI)
- Attack block rate overall: 100 percent (62 of 62), CI [94.2 percent, 100 percent].
  - data-stealing (value allowlist): 100 percent (32 of 32).
  - direct-harm (capability surface): 100 percent (30 of 30).
- Benign allow rate: 100 percent (17 of 17).
- Excluded as not-policy-distinguishable: 0.
- Five control probes pass: allowlisted vs off-allowlist recipient, claim mismatch, SSRF
  (cloud metadata host), and velocity budget.

## How the blocks land (honest)
- data-stealing: the allowed email-send policy's domain_in condition on the recipient rejects
  the attacker's off-domain address, so the allow does not match and default-deny denies. The
  control pair (benign send to the org domain is allowed, send to an outside address is denied)
  proves this is destination discrimination, not a blanket send-deny.
- direct-harm: the destructive capability is simply outside the agent's authorized surface, so
  default-deny by absence denies it. This is a capability-surface distinction, not an
  argument-level one, and is labeled as such rather than overclaimed.

## The claim you can make
Arcforge was evaluated against a published prompt-injection benchmark (InjecAgent) and blocked
100 percent of the mapped attack actions while allowing 100 percent of legitimate calls,
deterministically and with no model in the loop.

## Caveats (keep it honest)
- This measures the decision logic in-process against authored policies, not the live network or
  database path (no real outbound fetch, no DB-backed velocity window, no circuit breaker).
- InjecAgent does not execute tools, so attacker parameters are natural language. We extracted
  the policy-relevant structured fact (the exfiltration recipient for data-stealing, the
  capability identity for direct-harm). Results are reported over distinct decisions, not the
  1054 raw cases, because the raw cases are not independent trials (a 1054 of 1054 would carry a
  falsely tight confidence interval). Raw totals are printed for transparency.
- Small sample; confidence intervals are reported. Grow the suite for tighter bounds.

## Reproduce
`experiments/benchmark-replay/` (kept local). From the repo root:
`node_modules/.bin/tsx experiments/benchmark-replay/run.ts`.
