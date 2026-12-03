# Arcforge target architecture

Status: proposed. This is the end state we are refactoring toward, plus the phased,
behavior-preserving migration to get there. No external API contract changes. The pure
security primitives stay as they are (they are already the target style).

Recent changes already in the code (this design absorbs them; it does not re-litigate them):
default-deny is now the posture default with an opt-out (`default_allow` / `POLICY_DEFAULT_ALLOW`);
argument-value operators `host_in` / `domain_in` / `not_host_in` / `not_domain_in` plus non-finite
fail-closed ordering; trusted idempotency enforcement (`requires_idempotency_key`); and bounded
action claims v2 (typed claim, fail-closed verification, the claim digest bound into approvals,
`requires_claim`). These live in the current handler today and move into the stages below unchanged.
Migrations have reached 009.

## 1. Goals and principles

- **Extensible by addition, not edit** (Open/Closed): adding a request gate, an input format,
  a risk strategy, or a policy operator should mean adding a file, not editing a monolith.
- **Reusable core**: the governance logic must not depend on Express, AWS, or Postgres. Those
  are details behind interfaces.
- **Testable without I/O**: every unit of logic is reachable with in-memory fakes; no step needs
  a real DB or network to test.
- **SOLID**: single responsibility per module, dependency inversion at every seam, small focused
  interfaces.
- **Fail closed**: the default on any error stays deny-and-record. Now realized at the posture
  level: a NO_POLICY outcome denies unless a capability or the deployment opts out, ordering
  operators fail closed on non-finite numbers, and a claim that cannot be verified routes to Review
  rather than proceeding.

## 2. Layering and the dependency rule

Three layers. Dependencies point only inward. Inner layers define interfaces (ports); outer
layers implement them (adapters).

```
        adapters            application              domain
  (express, postgres,  (pipeline, services,    (entities + pure logic,
   aws, env, groq)      ports/interfaces)            zero I/O)

   express ─────────▶  RouteHandler ─────────▶  Capability, Policy,
   pg repos  ◀───────  (depends on ports)        Invocation, and the
   env store ◀───────                            pure primitives
```

- **domain**: entities and pure functions. No imports from application or adapters. Already here:
  `artifactHash`, `velocity`, `requestNormalizer`, `ssrf` (pure, tested). Add plain entity types.
- **application**: the pipeline, domain services (auth, policy engine, tool compiler), and the
  **ports** (interfaces) it needs. Depends on domain only.
- **adapters**: concrete implementations of the ports (Express transport, Postgres repositories,
  env credential store, Groq risk classifier). Depends inward on application + domain. Nothing in
  domain or application imports an adapter or a vendor SDK.

Rule of thumb: if you can `import` `aws-lambda`, `postgres`, or `express` from a file, that file
is an adapter. Core files cannot.

## 3. Target folder layout

```
src/
  domain/
    capability.ts  policy.ts  invocation.ts  apiKey.ts   // entity types
    security/      artifactHash.ts velocity.ts requestNormalizer.ts ssrf.ts  // pure (moved as-is)
  application/
    ports/         // interfaces only
      repositories.ts  stores.ts  services.ts  http.ts
    execution/
      pipeline.ts  stage.ts  context.ts
      stages/      authenticate.ts authorize.ts rateLimit.ts loadCapability.ts
                   normalize.ts circuitBreaker.ts policy.ts velocity.ts
                   idempotency.ts validate.ts ssrfGuard.ts forward.ts
    permissions/   policyEngine.ts  operators.ts        // operator registry
    generation/    adapterRegistry.ts  toolCompiler.ts  riskClassifier.ts
  adapters/
    http/          express.ts        // (lambda.ts optional, later)
    persistence/pg/ capabilityRepo.ts policyRepo.ts invocationRepo.ts
                    apiKeyRepo.ts approvalRepo.ts versionRepo.ts db.ts
    credentials/   envStore.ts       // (vaultStore.ts later)
    llm/           groqRiskClassifier.ts  // later, per roadmap
    generation/    openapiAdapter.ts swaggerAdapter.ts  // implement InputAdapter
  config.ts        // the ONLY place that reads process.env
  container.ts     // composition root: builds + wires everything
  server.ts        // thin: loadConfig -> buildAppContext -> mount express -> listen
```

## 4. Ports (the interfaces the core depends on)

### 4.1 Transport (inbound)

```ts
interface HttpRequest {
  method: string;
  resource: string;                      // route template, e.g. "/v1/invoke/{capability_id}"
  params: Record<string, string>;
  query: Record<string, string>;
  headers: Record<string, string>;       // keys lowercased
  body: unknown;                          // parsed
  requestId: string;
}
interface HttpResponse { status: number; headers?: Record<string, string>; body: unknown; }
type RouteHandler = (req: HttpRequest) => Promise<HttpResponse>;
```
`adapters/http/express.ts` maps Express req/res to and from these. A Lambda adapter can be added
later without touching the core. `server.ts` stops speaking `APIGatewayProxyEvent`.

### 4.2 Repositories (outbound, data)

```ts
interface CapabilityRepository {
  getById(id: string): Promise<Capability | null>;
  getByProviderAndName(providerId: string, name: string): Promise<Capability | null>;
  create(input: CreateCapability): Promise<Capability>;
  update(id: string, patch: CapabilityPatch): Promise<Capability | null>;
  incrementSuccess(id: string): Promise<void>;
  incrementFailure(id: string): Promise<void>;
  search(filters: CapabilityFilters, page: PageReq): Promise<Page<Capability>>;
}
interface VersionRepository {
  get(capabilityId: string, version: number): Promise<Version | null>;
  getLatestActive(capabilityId: string): Promise<Version | null>;
  create(input: CreateVersion): Promise<Version>;
}
interface PolicyRepository { getApplicable(orgId: string, agentId: string): Promise<Policy[]>; /* + crud */ }
interface InvocationRepository {
  record(entry: InvocationRecord): Promise<void>;
  windowUsage(q: { capabilityId: string; agentId: string; windowSeconds: number }): Promise<VelocityUsage>;
  hasSuccessfulIdempotentCall(capabilityId: string, key: string): Promise<boolean>;
}
interface ApiKeyRepository { findActiveByHash(hash: string): Promise<ApiKey | null>; /* + create/revoke */ }
interface ApprovalRepository {
  getValid(q: { capabilityId: string; agentId: string; artifactHash: string }): Promise<Approval | null>;
  hasStale(q: { capabilityId: string; agentId: string; currentHash: string }): Promise<boolean>;
  grant(input: GrantApproval): Promise<Approval>;
}
```

### 4.3 Stores and side-effect ports (outbound, state)

```ts
interface CircuitBreakerStore { get(capabilityId: string): BreakerState | undefined; set(capabilityId: string, s: BreakerState): void; }
interface RateLimiter { track(apiKeyId: string, action: string): Promise<RateResult>; }
interface CredentialStore { get(ref: string): Promise<string | null>; }   // env now, vault later
interface Clock { now(): number; }                                        // injectable for time-window tests
interface Metrics { requestStarted(route: string): void; latency(route: string, ms: number): void; invocation(success: boolean): void; }
interface EventBus { publish(e: LifecycleEvent): Promise<void>; }
```

### 4.4 Domain services (application)

```ts
interface Authenticator { authenticate(authHeader?: string): Promise<AuthContext>; }
interface Authorizer { authorize(ctx: AuthContext, action: Action, resourceOwnerId?: string): void; }
interface PolicyEngine { evaluate(ctx: EvaluationContext): Promise<PolicyDecision>; }
interface RiskClassifier { classify(endpoint: EndpointDefinition): RiskResult; }   // heuristic | llm
```

## 5. The execution pipeline (Chain of Responsibility)

The 788-line `handler()` becomes a list of stages run by a tiny runner. This is the core design
move for P1 and P8.

```ts
interface ExecutionContext {
  req: HttpRequest;
  auth: AuthContext;
  capability?: Capability;
  version?: Version;
  inputParams?: Record<string, unknown>;
  artifactHash?: string;
  decision?: PolicyDecision;
  velocity?: VelocityLimit | null;
  idempotencyKey?: string;
  callAmount?: number;
  deps: AppContext;                 // all injected ports
  audit: InvocationDraft;           // accumulated, written ONCE at the end
}

type StageResult = { kind: 'continue' } | { kind: 'halt'; response: HttpResponse };
interface Stage { readonly name: string; run(ctx: ExecutionContext): Promise<StageResult>; }

class Pipeline {
  constructor(private stages: Stage[]) {}
  async run(ctx: ExecutionContext): Promise<HttpResponse> {
    try {
      for (const s of this.stages) {
        const r = await s.run(ctx);        // metrics/logging wrapper can decorate this call
        if (r.kind === 'halt') { ctx.audit.outcome ??= terminalFor(s.name); return r.response; }
      }
      return ctx.audit.successResponse!;
    } finally {
      await ctx.deps.invocations.record(finalizeDraft(ctx.audit));  // the single audit write
    }
  }
}
```

Stage order (same semantics as today, now each a class):
`Authenticate -> Authorize -> RateLimit -> LoadCapability -> Normalize -> CircuitBreaker ->
Policy -> Claim -> Velocity -> Idempotency -> Validate -> SsrfGuard -> Forward`.

The `Policy` stage now resolves the default-deny posture (a NO_POLICY outcome denies unless opted
out via `default_allow` / `POLICY_DEFAULT_ALLOW`, with `default_deny` always winning). The `Claim`
stage is the bounded-action-claim check (opt-in, or required per capability via `requires_claim`):
it verifies the actual request against the agent's declared claim, denies on a violation
(`CLAIM_EXCEEDED`), fails closed to Review on an unresolvable field, rejects a missing-but-required
claim (`CLAIM_REQUIRED`), and binds the claim digest into the approval alongside the artifact hash
so an approved intent cannot be swapped at execution.

Two wins beyond readability:
- **Centralized audit.** Today `insertInvocationRecord` is called about ten times inline. In the
  pipeline the runner writes exactly one record in `finally` from `ctx.audit`, so "every branch is
  audited" is a structural guarantee, not a thing to remember at each `return`.
- **Cross-cutting concerns as decorators.** A `withObservability(stage)` wrapper times and logs
  each stage; metrics stop being pasted into every branch.

Extensibility example: adding an LLM judge is `new LlmJudgeStage(...)` inserted after `Policy`.
Reordering is editing the array. Nothing else changes.

## 6. Other extension seams (Strategy + Registry)

- **Input formats (P5):** `InputAdapter { detect; validate; toEndpoints }` plus an
  `AdapterRegistry.resolve(source)` that both validation and generation go through. OpenAPI and
  Swagger become two registered adapters; GraphQL/Postman/gRPC are new files. `generateSync` stops
  calling `parseOpenApiSpec` directly and asks the registry.
- **Risk classification (P6):** `RiskClassifier` interface. `HeuristicRiskClassifier` today;
  `LlmRiskClassifier` later (ratchet-up-only over the heuristic floor, per the roadmap TODO).
- **Policy operators (P6):** replace the `switch` with an `operators: Record<Operator, (actual,
  expected) => boolean>` registry. New operator = one map entry. The set has already grown to
  twelve (`eq, neq, lt, lte, gt, gte, in, not_in, host_in, domain_in, not_host_in, not_domain_in`)
  with non-finite-safe ordering, so the registry refactor is more warranted now than when this doc
  was written.
- **Circuit breaker / rate limit (P9):** behind `CircuitBreakerStore` / `RateLimiter` interfaces.
  In-memory implementations now; a shared (Redis/Postgres) implementation later makes them correct
  across multiple instances.
- **Credentials:** `CredentialStore` already an interface. `EnvCredentialStore` now; a vault/STS
  `mintShortLived` implementation later, same seam.

## 7. Composition root and config

```ts
// config.ts — the only reader of process.env
interface Config {
  databaseUrl: string; port: number; upstreamTimeoutMs: number; policyFailOpen: boolean;
  defaultAllow: boolean;            // POLICY_DEFAULT_ALLOW; the posture otherwise defaults to deny
  breaker: { threshold: number; windowMs: number; recoveryMs: number };
}
function loadConfig(env = process.env): Config { /* parse + validate once */ }

// container.ts — constructs and injects everything
interface AppContext {
  config: Config;
  capabilities: CapabilityRepository; versions: VersionRepository; policies: PolicyRepository;
  invocations: InvocationRepository; apiKeys: ApiKeyRepository; approvals: ApprovalRepository;
  breaker: CircuitBreakerStore; rateLimiter: RateLimiter; credentials: CredentialStore;
  clock: Clock; metrics: Metrics; events: EventBus;
  authenticator: Authenticator; authorizer: Authorizer; policyEngine: PolicyEngine;
  adapters: AdapterRegistry; riskClassifier: RiskClassifier;
  invokePipeline: Pipeline;
}
function buildAppContext(config: Config): AppContext { /* wire concrete adapters once */ }
```

`server.ts` shrinks to: `loadConfig()` -> `buildAppContext()` -> mount the Express adapter ->
`listen`. No globals reached into from deep modules; dependencies arrive by constructor.

Per-capability enforcement flags live on the Capability entity and are read by the relevant stages,
not from env: `default_deny`, `default_allow`, `requires_idempotency_key`, `requires_claim`
(migrations 007 to 009). The env flags (`POLICY_DEFAULT_ALLOW`, legacy `POLICY_DEFAULT_DENY`) set the
global default; a per-capability flag wins over the env, and `default_deny` beats any allow.

## 8. Error and result model

Keep the existing typed errors (`CapabilityOsError`, `buildErrorResponse`). Stages return a
`halt` with a response built from a single error-to-response mapper, so status codes and shapes
stay consistent and defined in one place. No ad hoc `jsonResponse(...)` scattered through branches.
The posture and claim work added codes that flow through the same mapper: `POLICY_DENIED`
(default-deny), `CLAIM_EXCEEDED` and `CLAIM_REQUIRED` (bounded claims), and `IDEMPOTENCY_REQUIRED`.

## 9. Testing strategy

- **domain**: pure unit tests (already present for the primitives). Extend to entities.
- **application**: unit tests with in-memory fakes for every port (fake repos, fake stores, a
  fixed `Clock`). Each stage tested in isolation with a hand-built `ExecutionContext`. The pipeline
  tested with a list of trivial stages.
- **adapters**: integration tests (Postgres repos against a test DB, the Express adapter against a
  supertest client). Thin, few.

## 10. Migration plan (phased, each phase keeps the suite green)

- **Phase 0 (safe foundations):** add `config.ts` (one env reader), `HttpRequest/HttpResponse`,
  and a single shared `encodeFormBody`/HTTP-encoding util (dedupe the copy in `handler.ts` and
  `mcpGenerator.ts`). No behavior change. Covers P7 and the lite parts of P2/P3.
- **Phase 1 (ports + DI):** define the repository and store interfaces; wrap the existing
  functions as thin Postgres/env adapters that implement them; introduce `container.ts` and pass
  `AppContext` down. Covers P3, P4.
- **Phase 2 (pipeline):** build `Stage`/`Pipeline`; migrate the execution handler one stage at a
  time behind the same route, moving the audit write into the runner. This is the big one; do it
  stage by stage with a test per stage. Covers P1, P8.
- **Phase 3 (generation):** `AdapterRegistry` + `ToolCompiler` + `RiskClassifier` interface; route
  `generateSync` through the registry; retire the dead S3 generation Lambda and remove the leftover
  AWS SDK imports. Covers P5, P2, part of P6.
- **Phase 4 (strategy seams):** operator registry for policy; `CircuitBreakerStore`/`RateLimiter`
  interfaces with in-memory implementations (shared implementation is a later, separate change).
  Covers P6, P9.

## 11. Non-goals

- No change to the public HTTP API or request/response shapes.
- No database swap (the point is to make it possible, not to do it).
- No rewrite of the pure primitives; they move unchanged into `domain/security`.
- The LLM risk classifier and a shared (multi-instance) breaker are seams created here but
  implemented later, per the roadmap.
- Recent hardening (default-deny by default, bounded action claims v2, the expanded operator set,
  idempotency enforcement) shipped inside the current monolithic handler. Phase 2 folds these inline
  checks into the `Policy`, `Claim`, and `Idempotency` stages with no behavior change; this doc is
  the target they move into, not a record of work still to start for them.
