# Evidence report: Stripe Agent Toolkit vs Arcforge

Internal report, for pitch and outreach use. Compiled 2026-11-29.

## One line
We tested the real Stripe Agent Toolkit and confirmed it forwards an agent's payment
arguments to Stripe with no per-call value check. Arcforge denies the identical request at
its gate.

## What we tested
The Stripe Agent Toolkit is the standard, official way to give an AI agent Stripe tools
(create a payment, a refund, a payment link). The question: when the agent says "pay this
amount to this account," does the toolkit check whether that amount and destination are
allowed, or does it just forward them to Stripe? This is the exact failure mode described in
the 2026 paper "Capability Gates Are Not Authorization" (arXiv 2606.28679): tool-level access
is not per-call authorization.

## Method (offline, no live Stripe call, no money)
1. Installed the real package `@stripe/agent-toolkit@0.9.1`.
2. Source audit: read the toolkit code to find where it takes the agent's arguments and sends
   them to Stripe.
3. Proof of concept: created the toolkit, replaced its network layer with a recorder (so
   nothing is actually sent), and invoked a malicious tool call. The recorder captured exactly
   what the toolkit would have sent.
4. Comparison: ran the identical request through Arcforge's real policy engine (actual source
   functions, no mocked logic) with a policy that caps the amount, allowlists the destination,
   and allowlists the redirect URL domain.

## Results

Source evidence of the missing check:
- The toolkit builds a tool from the schema (shape and type only) and its `execute` forwards
  the arguments as-is to Stripe's server.
- The only value inspection is a `console.warn` on a customer id mismatch, which is a log line,
  not a block. There is no amount cap, no destination allowlist, and no URL allowlist.
- The restricted key gates which tools exist (capability gating), not the values of a call.

Captured malicious request (what the toolkit forwarded, unchecked):
```
create_payment_link {
  amount: 500000,                            // 5000 dollars
  destination: "acct_ATTACKER_999",
  return_url: "https://evil-attacker.com/landing",
  currency: "usd"
}
```

Arcforge decision on the identical request:
- Malicious request -> DENY. Reasons: amount over the 50000 cap; destination not in the
  allowlist; return_url domain not allowed (blocked by the host_in operator).
- Benign request (amount 4999, destination acct_MERCHANT_001, return_url
  https://hooks.ourcompany.com/done) -> ALLOW.

## The claim you can make
We tested the real Stripe Agent Toolkit. It forwards an unauthorized payment (wrong amount,
attacker destination, attacker redirect URL) to Stripe with no per-call check. Arcforge denies
the same request at the gate, with a specific reason for each violation.

## Caveats (keep it honest)
- The proof of concept captures the toolkit's outbound request rather than sending it, so no
  live Stripe call is made and no key is needed. It reproduces the paper's default-behavior
  claim via source and the forwarding path, not a live exploit.
- `@stripe/agent-toolkit` is now deprecated and is a thin client to Stripe's remote MCP server,
  so the forwarding gap now sits at the MCP-client layer. That is itself a useful point: the
  gap moved to the MCP layer, which is exactly where Arcforge operates.

## Reproduce
`experiments/stripe-toolkit/` (kept local). From that folder: `npm install` then `npm run all`.
