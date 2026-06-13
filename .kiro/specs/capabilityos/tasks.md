# CapabilityOS Implementation Tasks

## Sprint 1: OpenAPI → Capability Registry → MCP Server (Completed ✅)
- [x] Wave 1: Project setup, network stack, S3/OpenSearch stacks, API Gateway foundations.
- [x] Wave 2: DB connection, registry schemas, search clients.
- [x] Wave 3: Auth keys, authorization rules, JSON Schema parsing, name validation.
- [x] Wave 4: Registry API handlers (register, search, list versions, deprecate, deactive).
- [x] Wave 5: OpenAPI spec validator, reference resolver, parser, S3 publisher.
- [x] Wave 6: Invocation gateway, execution proxy, circuit breaker, rate limit tracking.
- [x] Wave 7: EventBridge, CloudWatch metrics, structured logs, alarm rules.
- [x] Wave 8: Integration and end-to-end tests.

---

## Sprint 2: Permission Engine, Gateway Policies, and Swagger 2.x Ingestion (Completed ✅)
- [x] S2-1: `003_add_risk_level.sql` — DB migration adding `risk_level` and `requires_approval` columns to capabilities table.
- [x] S2-2: `004_add_policies.sql` — DB migration creating the permissions `policies` table.
- [x] S2-3: `005_enhance_invocation_records.sql` — DB migration adding tracking metadata columns to invocation_records table.
- [x] S2-4: Update `mcpGenerator.ts` — Implement heuristic risk level classification and approval flagging.
- [x] S2-5: Update `constants.ts` — Add RiskLevel and PolicyDecision constants.
- [x] S2-6: Update `registry/repository.ts` — Propagate risk level and approval fields during create/read.
- [x] S2-7: `policyEngine.ts` — Implement RBAC + ABAC glob pattern matching and conditional evaluation logic.
- [x] S2-8: `policyRepository.ts` — Policy database CRUD query repository.
- [x] S2-9: `permissions/handler.ts` — Lambda endpoint routing handler for policies management.
- [x] S2-10: Update `execution/handler.ts` — Integrate Policy Engine evaluation step before forwarding requests.
- [x] S2-11: `swaggerAdapter.ts` — Implement Swagger 2.x specification conversion adapter.
- [x] S2-12: Update `validator.ts` — Detect Swagger 2.x specifications and route to the correct parser.
- [x] S2-13: Update CDK Stack — Define permissions-handler Lambda and wire the policies API Gateway routes.
- [x] S2-14: Test coverage — Unit tests verifying risk classification, Swagger parsing, and policy rules.

---

## Sprint 3: Observability Dashboard and Capability Testing Service (Completed ✅)
- [x] S3-1: `005_create_test_runs.sql` — DB migration creating the test_runs table to log validation history.
- [x] S3-2: `observability/repository.ts` — Database queries for agent telemetry, active agents, timelines, and usage stats.
- [x] S3-3: `observability/handler.ts` — Lambda handler for dashboard API endpoints.
- [x] S3-4: `testing/testRunner.ts` — Implement API validation test executor and MCP schema compliance validation.
- [x] S3-5: `testing/handler.ts` — Lambda handler for running tests and retrieving test reports.
- [x] S3-6: Update CDK Stack — Wire observability-handler and testing-handler Lambdas to API Gateway routes.
- [x] S3-7: Test coverage — Unit tests for capability testing runner and dashboard stats queries.
- [x] S3-8: Update spec documentation — Update requirements.md, design.md, and tasks.md documents to incorporate updated module structures.
