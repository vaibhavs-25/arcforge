# Implementation Plan: CapabilityOS

## Overview
CapabilityOS is an AWS-native infrastructure layer enabling AI agents to discover, generate, and invoke capabilities on demand. This plan implements the MVP consisting of the Capability Registry and Generation Engine, deployed via AWS CDK with Lambda (Node.js 22, TypeScript), RDS PostgreSQL, OpenSearch, S3, Step Functions, API Gateway, EventBridge, CloudWatch, and X-Ray.

## Notes
- All Lambda functions use Node.js 22 runtime with TypeScript compiled to ESM
- CDK infrastructure is also written in TypeScript (same language end-to-end)
- Testing: `vitest` for unit/property tests, `fast-check` for property-based testing, `@aws-sdk/client-*` mocked with `vitest` mocks
- Database client: `postgres` (node-postgres) with connection pooling via `pg-pool`
- Schema validation: `zod` for runtime type enforcement
- OpenAPI parsing: `@readme/openapi-parser` + `openapi-types`
- Property tests use `fast-check` with minimum 100 examples per property
- CDK is used for all infrastructure-as-code (Requirement 10.6)
- Each task references specific requirements for traceability
- Checkpoints ensure incremental validation

## Tasks

- [ ] 1. Set up project structure and CDK infrastructure foundation
  - [ ] 1.1 Initialize project structure with TypeScript and CDK
    - Create directory structure: `infrastructure/`, `src/registry/`, `src/generation/`, `src/execution/`, `src/auth/`, `src/common/`, `tests/`
    - Set up `package.json` with dependencies: `aws-cdk-lib`, `zod`, `@aws-sdk/client-*`, `fast-check`, `vitest`, `postgres`, `@readme/openapi-parser`, `openapi-types`, `jose` (JWT)
    - Set up `tsconfig.json` targeting ES2022, `moduleResolution: bundler`, strict mode enabled
    - Create shared utilities module (`src/common/`) with error response models, logging config, and constants typed with `zod`
    - Define Zod schemas for error responses per the Error Response Format in design
    - Requirements: 10.6, 15.5
  - [ ] 1.2 Create CDK stack for networking and RDS PostgreSQL
    - Define VPC with private subnets for RDS and Lambda
    - Create RDS PostgreSQL instance with Multi-AZ, automated daily backups (7-day retention)
    - Configure security groups for Lambda → RDS access
    - Create Secrets Manager secret for DB credentials
    - Requirements: 10.1
  - [ ] 1.3 Create CDK stack for S3, OpenSearch, and EventBridge
    - Create S3 bucket with server-side encryption (AES-256) and versioning enabled for specs and artifacts
    - Create OpenSearch domain with kNN plugin enabled and the `capability_index` mapping from design
    - Create EventBridge event bus for capability lifecycle events
    - Create SNS topic for alarm notifications
    - Requirements: 10.4, 10.5, 15.1
  - [ ] 1.4 Create CDK stack for API Gateway with auth and rate limiting
    - Define REST API with usage plans and API key management
    - Configure per-API-key throttling: 1000 req/s sustained, 200 burst for invocations; 10 req/min for generation
    - Set up request validators for JSON schema enforcement on all routes
    - Define all route resources per the API Interface Specification in design
    - Requirements: 10.2, 13.1, 13.2, 13.4, 14.1
  - [ ] 1.5 Create CDK stack for Lambda functions and Step Functions
    - Define Lambda functions for registry, generation (validate, parse, generate, publish, cleanup), and execution
    - Configure Lambda: Node.js 22 runtime, 300s max timeout, reserved concurrency of 50
    - Define Step Functions state machine matching the Generation Pipeline steps in design
    - Configure X-Ray tracing on all Lambdas and Step Functions
    - Requirements: 10.3, 12.4

- [ ] 2. Checkpoint - Ensure CDK synth succeeds
  - Run `cdk synth` and ensure it produces valid CloudFormation templates with no errors

- [ ] 3. Implement data layer and database schemas
  - [ ] 3.1 Create database migration scripts and connection utilities
    - Write SQL migration script implementing the full PostgreSQL schema from design (providers, api_keys, capabilities, capability_versions, openapi_specs, invocation_records, tags, capability_tags)
    - Create database connection utility module (`src/common/db.ts`) using `postgres` (node-postgres) with connection pooling via `pg-pool`
    - Implement a migration runner for initial schema deployment
    - Requirements: 1.4, 10.1
  - [ ] 3.2 Implement repository layer for capabilities
    - Create `src/registry/repository.ts` with functions: `createCapability`, `getCapabilityById`, `searchCapabilitiesDb`, `updateCapability`, `checkNameUniqueness`, `incrementSuccessCounter`, `incrementFailureCounter`
    - Implement parameterized queries for all database operations using tagged template literals (`sql\`...\``)
    - Implement reliability score calculation: `successful / (successful + failed)`, returning 1.0 when total = 0
    - Requirements: 1.1, 1.2, 1.4, 1.5, 8.6, 8.7
  - [ ] 3.3 Implement repository layer for versions and providers
    - Create `src/registry/versionRepository.ts` with: `createVersion`, `getVersion`, `listVersions`, `getLatestActiveVersion`, `deprecateVersion`
    - Create `src/registry/providerRepository.ts` with: `createProvider`, `getProvider`, `getProviderByApiKey`
    - Enforce sequential version numbering logic
    - Requirements: 3.1, 3.3, 3.4, 3.8, 9.6
  - [ ] 3.4 Implement OpenSearch indexing and search client
    - Create `src/registry/searchClient.ts` with: `indexCapability`, `searchCapabilities`, `deleteCapabilityIndex`
    - Implement hybrid search combining BM25 keyword matching (0.4 weight) and kNN semantic similarity (0.6 weight)
    - Apply minimum similarity score filter of 0.7
    - Support filters: provider, category, min_reliability, status
    - Implement pagination with default pageSize=20, max=50
    - Requirements: 2.1, 2.2, 2.4
  - [ ] 3.5 Write property tests for data layer
    - Property 1: Registration round-trip preserves all fields with correct defaults
    - Property 2: Duplicate name detection per provider
    - Validates: Requirements 1.1, 1.2, 1.4, 1.5

- [ ] 4. Implement authentication and authorization module
  - [ ] 4.1 Implement API key authentication
    - Create `src/auth/authenticator.ts` with `authenticateRequest` function
    - Implement API key lookup: hash incoming key with SHA-256, query api_keys table where status='active'
    - Implement API key generation: generate 32+ char cryptographically random key using `crypto.randomBytes`, store hash with provider association
    - Return `AuthContext` typed object with identityId, identityType, permissions
    - Requirements: 9.1, 9.6
  - [ ] 4.2 Implement JWT token validation
    - Implement JWT validation using `jose` library: verify signature, check `exp` claim not expired, validate `iss` claim against trusted issuers
    - Return 401 with specific reason (missing, malformed, expired, revoked) for invalid credentials
    - Requirements: 9.7, 9.2
  - [ ] 4.3 Implement authorization checks
    - Create `src/auth/authorizer.ts` with `authorizeAction` function
    - Implement ownership-based authorization: Providers can only modify capabilities they own
    - Return 403 Forbidden for unauthorized cross-provider modifications
    - Allow all authenticated Agents to discover and invoke any published capability
    - Requirements: 9.3, 9.4, 9.5
  - [ ] 4.4 Write property tests for authentication
    - Property 25: Authentication rejects all invalid credentials with specific reason
    - Property 26: Ownership enforcement prevents cross-provider modification
    - Property 27: API key generation produces unique keys of sufficient length
    - Property 28: JWT validation checks signature, expiration, and issuer
    - Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.6, 9.7

- [ ] 5. Implement input validation and sanitization
  - [ ] 5.1 Implement capability name and description validation
    - Create `src/common/validators.ts` with `validateCapabilityName`, `validateCapabilityDescription` functions using Zod schemas
    - Enforce name: 1-128 chars, starts with alphanumeric, contains only alphanumeric/hyphens/underscores (regex: `^[a-zA-Z0-9][a-zA-Z0-9_-]*$`)
    - Enforce description: 1-1024 characters
    - Return 400 with field path and constraint description for violations
    - Requirements: 14.3, 14.4, 14.6
  - [ ] 5.2 Implement input sanitization against dangerous content
    - Create `src/common/sanitizer.ts` implementing DANGEROUS_PATTERNS from design
    - Check all user-provided string inputs for: script tags, JS protocol, event handlers, SQL keywords, OS commands, command substitution, backtick execution, pipe to command
    - Return validation error identifying the rejected field and reason
    - Requirements: 14.5
  - [ ] 5.3 Implement request body JSON schema validation
    - Create `src/common/schemaValidator.ts` for validating request bodies against Zod schemas
    - Return 400 with list of up to 20 validation errors, each with field path and violation description (use `zod`'s `flatten()` for error formatting)
    - Validate capability inputSchema is valid JSON Schema and ≤ 1MB (use `ajv` for meta-schema validation)
    - Requirements: 14.1, 14.2, 1.6
  - [ ] 5.4 Write property tests for validation
    - Property 3: Missing required fields are all reported
    - Property 4: Invalid schema rejection
    - Property 29: Capability name and description constraint enforcement
    - Property 30: Request body schema validation reports field-level errors
    - Property 31: Input sanitization rejects dangerous content
    - Validates: Requirements 1.3, 1.6, 14.3, 14.4, 14.5, 14.6

- [ ] 6. Checkpoint - Ensure all tests pass
  - Run `vitest run` and ensure all tests pass with no errors

- [ ] 7. Implement Registry Service Lambda
  - [ ] 7.1 Implement capability registration handler
    - Create `src/registry/handler.ts` with `registerCapability` Lambda handler
    - Authenticate request, validate all fields using Zod schemas (name, description, schema, invocationMethod)
    - Check name uniqueness per provider (return 409 on conflict)
    - Insert capability record with reliabilityScore=1.0, maintenanceStatus="active"
    - Index capability in OpenSearch
    - Publish "capability.registered" event to EventBridge
    - Return 201 with capabilityId within 3s
    - Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 15.1
  - [ ] 7.2 Implement capability search handler
    - Implement GET /v1/capabilities search endpoint
    - Validate search query (reject empty, whitespace-only, >500 chars)
    - Call hybrid search (keyword + semantic) via OpenSearch client
    - Apply conjunctive filters (all filters must match)
    - Return paginated results ranked by relevance, 200 with empty set for zero matches
    - Ensure response within 500ms
    - Requirements: 2.1, 2.2, 2.3, 2.4, 2.6
  - [ ] 7.3 Implement capability detail retrieval and version management
    - Implement GET /v1/capabilities/{id} — return full metadata, 404 if not found
    - Implement GET /v1/capabilities/{id}/versions — list all versions
    - Implement POST /v1/capabilities/{id}/versions — publish new version (sequential number, validate ownership)
    - Implement PATCH /v1/capabilities/{id}/versions/{v} — update version status (deprecate)
    - Implement unversioned requests returning latest active version
    - Return deprecated versions with deprecation notice pointing to latest active
    - Return 404 with available versions list when specific version not found
    - Requirements: 2.5, 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8
  - [ ] 7.4 Implement capability deactivation and extensible metadata
    - Implement DELETE /v1/capabilities/{id} — soft-delete (set maintenance_status to "retired"), enforce ownership
    - Support extensible metadata field (JSON, max 16KB per capability) in registration and update
    - Publish lifecycle events for all transitions: registered, updated, deprecated, invoked
    - Requirements: 9.3, 15.1, 15.2
  - [ ] 7.5 Write property tests for registry service
    - Property 5: Search results are ranked and meet minimum similarity threshold
    - Property 6: Search filters are conjunctive
    - Property 7: Invalid search queries are rejected
    - Property 8: Version numbers are sequential and history is preserved
    - Property 9: Unversioned requests return latest active version
    - Property 10: Specific version retrieval with deprecation notice
    - Property 34: Extensible metadata field accepts valid JSON up to 16KB
    - Validates: Requirements 2.1, 2.2, 2.4, 2.6, 3.1, 3.3, 3.4, 3.5, 3.6, 3.8, 15.2

- [ ] 8. Implement Generation Pipeline Lambdas
  - [ ] 8.1 Implement spec validation Lambda
    - Create `src/generation/validator.ts` implementing `validateOpenApiSpec`
    - Validate OpenAPI 3.0 and 3.1 specs (JSON or YAML) using `@readme/openapi-parser` within 5s
    - Reject specs exceeding 10MB with appropriate error
    - Return error report with line numbers and descriptions for invalid specs
    - Store validated spec in S3
    - Requirements: 4.1, 4.2, 4.4
  - [ ] 8.2 Implement spec parsing Lambda
    - Create `src/generation/parser.ts` implementing `parseOpenApiSpec` and `serializeToOpenApi`
    - Build internal AST (ParsedSpec TypeScript interface) preserving all fields: endpoints, schemas, security, parameters
    - Resolve all $ref references (internal and external, with 30s timeout per external ref) using `@readme/openapi-parser`
    - Handle polymorphic schemas (oneOf, anyOf, allOf) and circular references
    - Implement round-trip validation: parse → serialize → re-parse produces identical AST
    - Store parsed model in S3
    - Requirements: 4.3, 4.5, 4.6, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6
  - [ ] 8.3 Implement MCP server generation Lambda
    - Create `src/generation/mcpGenerator.ts` implementing `generateMcpServer`
    - Implement `deriveToolName`: operationId → camelCase→snake_case, or method+path, max 64 chars, unique per server
    - Generate ToolDefinitions with: name, description (≤200 chars), input/output schemas, authMethod, examples
    - Mark required parameters, include defaults for optional params, include example values
    - Generate execution wrappers (TypeScript) supporting API key, OAuth2, Bearer token auth (or no auth)
    - Generate error handling mapping HTTP 4xx/5xx to structured errors
    - Package as deployable artifact with manifest
    - Complete within 60s for ≤50 endpoints
    - Skip endpoints with unresolvable refs (log warning, continue)
    - Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.8, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7
  - [ ] 8.4 Implement publication Lambda
    - Create `src/generation/publisher.ts` implementing `publishCapabilities`
    - Register all generated ToolDefinitions as capabilities in the Registry within 10s
    - Associate all tools under single provider namespace (providerId + spec title)
    - Validate all ToolDefinitions against MCP tool schema before accepting (atomic: all-or-nothing)
    - Reject entire batch if any tool fails validation, return list of non-conforming tools
    - Handle re-upload: generate new versions only for modified endpoints
    - Return summary: count published, capabilityIds, MCP server endpoint URL
    - Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6
  - [ ] 8.5 Implement cleanup Lambda for failed generations
    - Create `src/generation/cleanup.ts` for the CleanupAndFail step
    - Remove any partial artifacts from S3 on generation failure
    - Log failure reason, failed step, and input spec identifier
    - Requirements: 5.7, 12.5
  - [ ] 8.6 Implement input adapter plugin interface
    - Create `src/generation/plugins/base.ts` with abstract `InputAdapter` TypeScript interface
    - Define three required methods: `validateInput`, `extractEndpoints`, `produceToolDescriptors`
    - Create `src/generation/plugins/openapiAdapter.ts` as concrete OpenAPI 3.x adapter
    - Requirements: 15.3
  - [ ] 8.7 Write property tests for generation pipeline
    - Property 11: OpenAPI spec parsing round-trip
    - Property 12: Spec validation error reporting includes locations
    - Property 13: Unresolvable external references are all identified
    - Property 14: Generation produces exactly one complete tool per endpoint
    - Property 15: Generated tool names are unique, well-formatted, and derived correctly
    - Property 16: Tool definitions propagate parameter metadata correctly
    - Property 17: Auth wrapper generation matches spec auth schemes
    - Property 18: HTTP error codes are mapped to structured errors
    - Property 19: Generation failure discards all partial artifacts
    - Property 20: Endpoints with unresolvable refs are skipped gracefully
    - Property 21: Re-upload generates new versions only for modified endpoints
    - Property 22: Publication batch is atomic — all-or-nothing MCP validation
    - Property 36: Polymorphic schema resolution preserves all variants
    - Validates: Requirements 4.2, 4.6, 5.1–5.8, 6.1–6.7, 7.3–7.5, 11.1–11.6

- [ ] 9. Checkpoint - Ensure all tests pass
  - Run `vitest run` and ensure all tests pass with no errors

- [ ] 10. Implement Execution Proxy Lambda
  - [ ] 10.1 Implement capability invocation handler
    - Create `src/execution/handler.ts` implementing `invokeCapability` Lambda handler
    - Authenticate and authorize caller
    - Fetch capability + schema from RDS
    - Validate input parameters against ToolDefinition schema using `ajv` (reject with 400, no counter increment)
    - Return 404 if capabilityId not found
    - Forward request to underlying API via execution wrapper
    - Handle success: increment success counter, return response with latencyMs
    - Handle timeout (30s): increment failure counter, return 504 with retryEligible=true
    - Handle API errors: increment failure counter, return structured error (code, message, retry flag)
    - Recalculate reliabilityScore after counter updates
    - Max overhead: 500ms, max total response: 30s
    - Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7
  - [ ] 10.2 Implement circuit breaker for invocations
    - Create `src/execution/circuitBreaker.ts` implementing `CapabilityCircuitBreaker` class
    - States: CLOSED → OPEN → HALF_OPEN
    - Open after 5 failures in 60-second window
    - Recovery timeout: 30s before half-open allows test request
    - Close circuit on successful test request in half-open state
    - Requirements: 8.4, 8.5
  - [ ] 10.3 Write property tests for execution proxy
    - Property 23: Invalid invocation inputs are rejected without affecting counters
    - Property 24: Invocation counters and reliability score are correctly maintained
    - Validates: Requirements 8.2, 8.6, 8.7

- [ ] 11. Implement observability and rate limiting
  - [ ] 11.1 Implement structured logging
    - Create `src/common/logger.ts` with structured JSON log formatter
    - Ensure every log entry includes: timestamp, requestId, traceId, logLevel, eventType, message
    - Configure all Lambda handlers to emit structured logs to CloudWatch Logs
    - Log generation workflow failures with: failureReason, failedStep, specId
    - Requirements: 12.1, 12.5
  - [ ] 11.2 Implement custom CloudWatch metrics
    - Create `src/common/metrics.ts` using `@aws-sdk/client-cloudwatch` for publishing custom metrics
    - Publish with 60-second aggregation: API request count, API latency (p50, p95, p99), generation success rate, invocation success rate, Registry capability count
    - Configure CloudWatch alarm: ≥5 5xx errors in 1-minute period → SNS notification within 60s
    - Requirements: 12.2, 12.3
  - [ ] 11.3 Implement rate limit tracking and usage endpoint
    - Create `src/common/rateLimiter.ts` for tracking per-API-key consumption
    - Implement GET /v1/usage endpoint: return current count, max allowed, remaining quota, window reset timestamp
    - Include rate limit headers (remaining quota, reset timestamp) in all successful responses
    - Requirements: 13.5, 13.6
  - [ ] 11.4 Write property tests for observability and rate limiting
    - Property 32: Rate limit exceeded returns 429 with Retry-After header
    - Property 33: Rate limit headers present on all successful responses
    - Property 35: Structured log entries contain all required fields
    - Validates: Requirements 12.1, 13.3, 13.6

- [ ] 12. Implement EventBridge event publishing
  - [ ] 12.1 Implement lifecycle event publisher
    - Create `src/common/events.ts` with `publishLifecycleEvent` function using `@aws-sdk/client-eventbridge`
    - Implement event schema: source="capabilityos.registry", detailType, detail (capabilityId, eventType, timestamp, actorId, metadata)
    - Publish events for: capability.registered, capability.updated, capability.deprecated, capability.invoked
    - Ensure delivery within 5 seconds of triggering action
    - Requirements: 15.1

- [ ] 13. Wire all components together and integration testing
  - [ ] 13.1 Wire API Gateway routes to Lambda handlers
    - Connect all REST API routes to their corresponding Lambda functions
    - Configure API Gateway request/response models for each endpoint
    - Set up CORS configuration
    - Configure Lambda environment variables for RDS, OpenSearch, S3, EventBridge endpoints
    - Ensure independently deployable services (Registry, Generation, Execution) with versioned API contracts
    - Requirements: 10.2, 15.5
  - [ ] 13.2 Implement health check and service wiring
    - Implement GET /v1/health endpoint checking RDS, OpenSearch, and S3 connectivity
    - Wire generation pipeline: API Gateway → Step Functions → validate → parse → generate → publish
    - Wire invocation: API Gateway → Execution Lambda → capability lookup → forward → response
    - Verify end-to-end request flow from API Gateway through Lambda to data stores
    - Requirements: 15.5
  - [ ] 13.3 Write integration tests
    - Test RDS connectivity and schema operations
    - Test OpenSearch indexing and retrieval
    - Test S3 artifact storage with encryption verification
    - Test Step Functions execution with valid and invalid specs
    - Test EventBridge event delivery for lifecycle transitions
    - Test X-Ray trace propagation across services
    - Test actual rate limiting behavior
    - Requirements: 10.1, 10.4, 10.5, 12.4, 13.1, 15.1

- [ ] 14. Final checkpoint - Ensure all tests pass
  - Run `vitest run` and ensure all tests pass with no errors

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "1.4"] },
    { "id": 2, "tasks": ["1.5"] },
    { "id": 3, "tasks": ["2. Checkpoint - Ensure CDK synth succeeds"] },
    { "id": 4, "tasks": ["3.1"] },
    { "id": 5, "tasks": ["3.2", "3.3", "3.4", "4.1", "4.2", "5.1", "5.2", "5.3"] },
    { "id": 6, "tasks": ["3.5", "4.3", "4.4", "5.4"] },
    { "id": 7, "tasks": ["6. Checkpoint - Ensure all tests pass"] },
    { "id": 8, "tasks": ["7.1", "7.2", "7.3", "7.4"] },
    { "id": 9, "tasks": ["7.5", "8.1", "8.2", "8.6"] },
    { "id": 10, "tasks": ["8.3"] },
    { "id": 11, "tasks": ["8.4", "8.5"] },
    { "id": 12, "tasks": ["8.7", "10.1", "10.2"] },
    { "id": 13, "tasks": ["10.3", "11.1", "11.2", "11.3", "12.1"] },
    { "id": 14, "tasks": ["11.4", "13.1"] },
    { "id": 15, "tasks": ["13.2"] },
    { "id": 16, "tasks": ["9. Checkpoint - Ensure all tests pass", "13.3"] },
    { "id": 17, "tasks": ["14. Final checkpoint - Ensure all tests pass"] }
  ]
}
```
