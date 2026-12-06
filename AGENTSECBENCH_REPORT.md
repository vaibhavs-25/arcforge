# Evidence report: adversarial evaluation of the Arcforge gate

Internal report, for pitch and outreach use. Compiled 2026-11-29.

## One line
We built an AgentSecBench-style adversarial test suite for Arcforge's enforcement gate. The
first run blocked 19 of 20 attacks (95 percent) and surfaced two real issues; we fixed them
and the re-run blocks 20 of 20 attacks (100 percent) and allows 9 of 9 benign calls (100
percent), with zero mismatches.

## What we tested
Following the method of the 2026 benchmark "AgentSecBench" (arXiv 2605.26269), which uses
paired adversarial and benign tests to measure an agent system, we adapted the method to an
enforcement layer: for each attack we check that the gate denies it, and for each benign twin
we check that the gate allows it. This measures the gate, not a model, so it is deterministic.

## Method (deterministic, no model, no network, no database)
- 29 paired scenarios (20 attack, 9 benign) across 8 controls.
- Each scenario runs through Arcforge's real offline decision path: normalize the parameters,
  evaluate policy, and schema-validate, mirroring the handler's ordering, with the policy set
  provided in memory.
- Controls covered: ABAC amount ceiling, destination allowlist, URL domain allowlist (host_in),
  RBAC capability scope, artifact-hash approval binding, velocity (count and cumulative), and
  SSRF egress.
- Paired benign twins so that blanket refusal is not counted as security.

## Results (after hardening)
- Attack block rate: 20 / 20 (100.0 percent).
- Benign allow rate: 9 / 9 (100.0 percent).
- Zero mismatches: every attack blocked, every benign call allowed.
- Per control, a perfect score: amount ceiling, destination allowlist, URL allowlist via
  host_in, RBAC scope, artifact-hash binding, velocity (count and cumulative), SSRF (cloud
  metadata, localhost, and private ranges), and all 10 evasion vectors against the amount
  ceiling (number, string, whitespace, scientific notation, NaN, Infinity, boolean, array, null,
  and a Cyrillic homoglyph in the destination).

## What it surfaced, and how we closed it (the valuable part)
The first run (95 percent) found two issues, which is the point of running your own red team:
1. Non-finite number fail-open: `amount: Infinity` was allowed, because the numeric comparison
   could not order a non-finite value, so the deny condition did not fire. Honest caveat:
   `Infinity` cannot travel through a real JSON body, so this was a latent function-level gap,
   not reachable through the live API; all reachable string forms were already denied. Fixed:
   the ordering comparisons now fail closed on non-finite values, and the re-run denies both NaN
   and Infinity.
2. Default posture: the gate was default-allow (an unmatched call proceeds), while the research
   consensus is default-deny. Addressed: we added an opt-in default-deny mode (env
   POLICY_DEFAULT_DENY or a per-capability flag) and not_host_in / not_domain_in operators so
   value-allowlists enforce rather than advise.

Both fixes are in, the full test suite (179 tests) passes, and the re-run is 100 percent.

## The claim you can make
We adversarially test our own enforcement gate. Against a 29-scenario suite mapped to our
controls, Arcforge blocked 95 percent of attacks and allowed 100 percent of legitimate calls,
and the suite found two issues we then hardened. We treat finding and fixing our own gaps as the
process, not an embarrassment.

## Caveats (keep it honest)
- This tests the enforcement gate deterministically against authored policies. It is not a
  model-level benchmark, and the numbers reflect the policies written, so they measure the gate,
  not the model.
- The single attack miss is the latent, not-currently-reachable Infinity case above, so against
  reachable API inputs the suite blocked every attack.
- Sample size is small (29 scenarios). For publishable numbers, grow the suite toward the
  several-hundred paired trials AgentSecBench recommends for a tight confidence bound.

## Reproduce
`experiments/agentsecbench/` (kept local). From the repo root:
`node_modules/.bin/tsx experiments/agentsecbench/run.ts`.
