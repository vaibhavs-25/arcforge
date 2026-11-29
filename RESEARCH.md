# Arcforge: related research

A curated reading list of research and references on AI agent security and governance,
relevant to what Arcforge does: deterministic, per-call authorization at an egress boundary
between AI agents and APIs, with capability-style credential handles, approval binding to a
hash of the exact tool, velocity caps, scope and SSRF checks, and a full audit trail.

Note: most entries are 2026 preprints and have not necessarily been peer reviewed. A few
circulating claims (for example a "ShareLock 90 percent success" number and a June 2026
Microsoft incident) appear only in single aggregators and are not verified here, so they are
left out.

## The three closest papers (read in full)

### Capability Gates Are Not Authorization: Confused-Deputy Failures in LLM Agent Frameworks
https://arxiv.org/abs/2606.28679
- Audited LangChain, LlamaIndex, and the Stripe Agent Toolkit: none does a deterministic,
  fail-closed, per-call value check by default. They gate which tools exist, then execute what
  the model emits.
- Schema validity is not authorization ("a type schema cannot decide whether a well-typed
  account=acct_ATTACKER_999 is authorized"). A runtime becomes a confused deputy when its only
  checks are tool-name existence and schema validity.
- Fix (ScopeGate): deterministic policy engine, no LLM in the decision, five stages, default
  deny, policy out-of-band and immutable, no policy element from model output. Bypass suite
  0/48, adaptive attacker 0/29, payment agent 10/10 unauthorized payouts denied.
- Adopt for Arcforge: argument-value allowlists (account, destination, redirect URL), ABAC
  attributes never sourced from agent context, strict-type amounts (deny NaN, Infinity, bool).

### AgentSecBench: Measuring Prompt Injection, Privacy Leakage, and Tool-Use Integrity in LLM Agents
https://arxiv.org/abs/2605.26269
- Argues authorization must be an enforced projection on the action, not prose in a prompt.
  "Untrusted tool outputs may describe data but cannot authorize actions."
- Finding: delimiter hardening (wrapping untrusted input in tags) performed worse than no
  defense; only enforcement closed the channels.
- Use it as an evaluation template: map scenarios to Arcforge controls (out-of-tenant read to
  ABAC, out-of-role call to RBAC, altered tool after approval to hash binding, call-rate bursts
  to velocity, metadata and internal URLs to SSRF), each with a benign twin, and report blocking
  rate plus benign-utility cost with confidence intervals. Do not cite their 0.000 number.

### Explanation-Bound Tool Execution: Server-Verified Action Claims Without Trusting Model Rationales
https://arxiv.org/abs/2607.25364
- The agent rationale is "neither authorization nor reliable introspection." Turn it into a
  typed, bounded action claim (operation, resource IDs, bounds, destination) and execute only if
  the claim agrees with server-held facts. "A missing fact cannot be silently replaced by a
  model assertion."
- Three-outcome lattice (Allow < Review < Deny), most-restrictive composition, and a digest
  freshness check (a stale claimed hash is a hard failure, which is the artifact-hash idea stated
  formally).
- Adopt for Arcforge: "unknown is not match", a non-executing Review tier, payload <= claim <=
  server intent bound checks, binding the claim digest into approvals, minimized replayable
  audit packets.

## Core thesis and formalism

- A Framework for Formalizing LLM Agent Security: https://arxiv.org/abs/2603.19469
- Agenra: A Language and Verified Core for Stateful LLM Agent Authorization: https://arxiv.org/abs/2608.22868

## Tool update gap, rug pulls, and TOCTOU (maps to artifact-hash approval binding)

- Beyond Prompt Injection: The Tool Update Gap in LLM Agent Security: https://arxiv.org/abs/2611.01976
- Unicode TAG-Block Concealment in MCP (approval-view fidelity gap): https://arxiv.org/abs/2607.05744
- MCP Tool Poisoning in Agentic AI Frameworks: A Cross-Framework Measurement Study: https://arxiv.org/abs/2611.03555

## Capability-based authorization and delegation (multi-agent roadmap)

- AgentCap: Capability-Based Runtime Authorization for Secure LLM Agent Execution: https://arxiv.org/abs/2611.00729
- Authorization Architectures for Tool-Using AI Agents (survey): https://arxiv.org/abs/2609.15906
- Overlaying Governance: A Compositional Authorization Framework for Delegation and Scope: https://arxiv.org/abs/2606.03518
- Crypto-bound identity-verified capability tokens for distributed AI agents: https://arxiv.org/abs/2609.30824
- Authorization for Self-Modifying AI Agent Populations (replacement, forking, rollback): https://arxiv.org/abs/2610.00347
- The Balkanization of Execution-Security Research for AI Coding Agents (review): https://arxiv.org/abs/2607.05743
- Bounded Agents: Delegation Security for Multi-Agent AI Systems: https://arxiv.org/abs/2608.15888
- Authorization Propagation in Multi-Agent AI Systems: https://arxiv.org/abs/2605.05440

## Parameter provenance and within-tool attacks

- ToolFence: Fine-Grained Authorization for Secure Tool-Using LLM Agents: https://arxiv.org/abs/2609.37196

## MCP-specific attacks, provenance, and defenses

- Log-To-Leak: Prompt Injection Attacks on Tool-Using LLM Agents via MCP: https://arxiv.org/abs/2610.36108
- AEGIS: Preventing Cross-Domain Resource Abuse in MCP: https://arxiv.org/abs/2608.20481
- AgentSentry: Mitigating Indirect Prompt Injection via Temporal Causal Diagnostics and Context Purification: https://arxiv.org/abs/2602.22724
- Full Provenance on the COSS Causal Axis (causal attribution, confused-deputy exclusion): https://arxiv.org/abs/2611.07164

## Identity, credentials, and agentic payments

- CSA, Agentic Identity and Access Management: https://www.coalitionforsecureai.org/wp-content/uploads/2026/04/agentic-identity-and-access-control.pdf
- WorkOS, How to secure agentic commerce transactions: https://workos.com/blog/how-to-secure-agentic-commerce
- The 2026 Singapore Consensus on Global AI Safety Research Priorities: https://arxiv.org/abs/2608.14611

## Industry and practitioner references

- CSA research note, MCP Tool Poisoning and AI Agent Exfiltration: https://labs.cloudsecurityalliance.org/research/csa-research-note-mcp-tool-poisoning-ai-agent-exfiltration-2/
- NeuralTrust, MCP Tool Poisoning and Rug Pull Attacks: https://neuraltrust.ai/blog/mcp-tool-poisoning
