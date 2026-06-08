# Requirements Document

## Introduction
CapabilityOS is an AWS-native infrastructure layer enabling AI agents to discover, generate, and invoke capabilities on demand. The MVP delivers:
1. Capability Registry — searchable PostgreSQL+OpenSearch database of agent-usable capabilities
2. Capability Generation Engine — LLM-orchestrated pipeline (Step Functions + Lambda) accepting OpenAPI 3.x specs and producing MCP-compliant servers

## Glossary
- Registry: Central PostgreSQL-backed database storing capability metadata, schemas, provider info, version history
- Capability: Discrete, agent-invocable function registered in the Registry with defined schema, invocation method, and provider
- Generation_Engine: LLM-orchestrated pipeline accepting OpenAPI specs and producing MCP-compliant tool definitions and execution wrappers
- MCP_Server: Model Context Protocol server generated from an OpenAPI spec exposing capabilities as callable tools
- Tool_Definition: Structured JSON schema describing a capability's inputs, outputs, auth requirements, and invocation contract
- OpenAPI_Spec: OpenAPI 3.x specification document (JSON or YAML)
- Agent: AI system that discovers and invokes capabilities through the Registry
- Provider: Entity that publishes capabilities to the Registry
- Capability_Version: Specific revision of a capability's schema and implementation
- Reliability_Score: Numeric score (0.0 to 1.0) representing observed success rate
- API_Gateway: AWS API Gateway exposing the CapabilityOS REST API
- Lambda_Orchestrator: AWS Lambda functions coordinating the generation workflow
- Execution_Wrapper: Generated code artifact handling auth, request formatting, error handling, retries

## Requirements

### Requirement 1: Capability Registration
**User Story:** As a Provider, I want to register a new capability in the Registry, so that AI agents can discover and use the capability.

**Acceptance Criteria:**
1. WHEN a Provider submits a capability registration request containing a name (alphanumeric, hyphens, and underscores only, max 128 chars), description (max 1024 chars), valid JSON Schema for input/output, and invocation method, THE Registry SHALL create a new capability record and return a unique capability identifier within 3 seconds.
2. IF a Provider submits a registration request with a capability name that already exists for the same Provider, THEN THE Registry SHALL reject the request and return a conflict error.
3. IF a Provider submits a registration request missing any required field, THEN THE Registry SHALL reject the request and return a validation error listing all missing fields.
4. THE Registry SHALL store: name, description, input schema, output schema, provider identifier, invocation method, version, creation timestamp, and maintenance status.
5. WHEN a capability is successfully registered, THE Registry SHALL assign initial Reliability_Score of 1.0 and maintenance status "active".
6. IF the schema is not a valid JSON Schema document or exceeds 1 MB, THEN THE Registry SHALL reject and return a validation error.

### Requirement 2: Capability Discovery
**User Story:** As an Agent, I want to search the Registry for capabilities matching my needs.

**Acceptance Criteria:**
1. WHEN an Agent submits a search query, THE Registry SHALL return a paginated ranked list ordered by relevance score within 500ms, default page size 20, max 50.
2. WHEN an Agent submits a search query with filters (provider, category, min reliability, status), THE Registry SHALL return only capabilities matching all filters.
3. WHEN a search matches zero capabilities, THE Registry SHALL return empty result set with 200 status.
4. THE Registry SHALL support semantic search using vector embeddings with minimum similarity score of 0.7.
5. WHEN an Agent requests capability details by identifier, THE Registry SHALL return complete metadata within 500ms.
6. IF query is empty, >500 chars, or whitespace-only, THEN THE Registry SHALL return validation error.
7. IF capability identifier does not exist, THEN THE Registry SHALL return a not-found error.

### Requirement 3: Capability Version Management
**User Story:** As a Provider, I want to publish new versions while maintaining backward compatibility.

**Acceptance Criteria:**
1. WHEN a Provider submits a new version, THE Registry SHALL validate, create a new Capability_Version record, assign next sequential integer version number, return new version identifier within 2 seconds.
2. IF new version request has missing/invalid required fields, THE Registry SHALL reject and return validation error.
3. WHEN a new version is published, THE Registry SHALL retain all previous versions and mark the new version as default for new consumers.
4. WHEN an Agent requests a capability without specifying version, THE Registry SHALL return the latest "active" version.
5. WHEN an Agent requests a specific active version, THE Registry SHALL return that exact version.
6. IF an Agent requests a deprecated version, THE Registry SHALL return it with a deprecation notice indicating the latest active version.
7. IF requested version does not exist, THE Registry SHALL return not-found error with list of available versions.
8. WHEN a Provider deprecates a version, THE Registry SHALL mark it deprecated and remove it as default for new consumers.

### Requirement 4: OpenAPI Specification Upload and Validation
**User Story:** As a Provider, I want to upload an OpenAPI specification for automatic capability generation.

**Acceptance Criteria:**
1. WHEN a Provider uploads an OpenAPI 3.x spec (JSON or YAML), THE Generation_Engine SHALL validate against OpenAPI 3.x schema within 5 seconds.
2. IF validation fails, THE Generation_Engine SHALL return error report listing all violations with line numbers and descriptions.
3. WHEN valid spec is uploaded, THE Generation_Engine SHALL extract all endpoints, request/response schemas, auth methods, parameters into structured internal representation.
4. IF spec exceeds 10 MB, THE Generation_Engine SHALL reject and return file size error.
5. WHEN spec has external $ref references, THE Generation_Engine SHALL resolve them within 30 seconds per reference.
6. IF external reference cannot be resolved within 30 seconds, THE Generation_Engine SHALL fail and return error identifying each unresolvable reference URI.

### Requirement 5: MCP Server Generation
**User Story:** As a Provider, I want the system to automatically generate an MCP server from my OpenAPI specification.

**Acceptance Criteria:**
1. WHEN a valid OpenAPI spec has been processed, THE Generation_Engine SHALL generate MCP-compliant server exposing each endpoint as a callable tool.
2. THE Generation_Engine SHALL generate Tool_Definitions containing: tool name, description, input parameters with types/constraints, output schema, required auth method.
3. WHEN spec defines auth schemes, THE Generation_Engine SHALL generate Execution_Wrappers supporting each defined auth method (API key, OAuth2, Bearer token).
4. THE Generation_Engine SHALL generate error handling mapping HTTP 4xx/5xx to structured error responses.
5. WHEN MCP server generation completes, THE Generation_Engine SHALL produce a deployable artifact as a self-contained package.
6. THE Generation_Engine SHALL complete MCP server generation within 60 seconds for specs with up to 50 endpoints.
7. IF MCP server generation fails, THE Generation_Engine SHALL halt, return error indicating failed step and reason, discard partial artifacts.
8. THE Generation_Engine SHALL generate unique tool names derived from operationId or HTTP method+path combination.

### Requirement 6: Tool Definition Generation
**User Story:** As a Provider, I want structured tool definitions so agents understand how to correctly invoke each capability.

**Acceptance Criteria:**
1. FOR EACH endpoint, THE Generation_Engine SHALL produce a Tool_Definition with: name (max 64 chars, snake_case), description (max 200 chars), JSON Schema for inputs/outputs.
2. WHEN an endpoint has required parameters, THE Generation_Engine SHALL mark them as required in Tool_Definition input schema.
3. WHEN an endpoint has optional parameters with defaults, THE Generation_Engine SHALL include defaults.
4. THE Generation_Engine SHALL generate descriptions under 200 chars containing HTTP method, action verb, and primary resource noun.
5. WHEN spec includes example values, THE Generation_Engine SHALL include them in Tool_Definition.
6. IF endpoint lacks operationId and description, THE Generation_Engine SHALL generate name from method+path and description from path/parameters/response schema.
7. IF Tool_Definition cannot be produced for endpoint, THE Generation_Engine SHALL skip that endpoint, log a warning, and continue.

### Requirement 7: Capability Publication
**User Story:** As a Provider, I want to publish generated capabilities to the Registry.

**Acceptance Criteria:**
1. WHEN MCP server generation completes, THE Generation_Engine SHALL register all Tool_Definitions in the Registry within 10 seconds.
2. WHEN capabilities are published, THE Registry SHALL associate all tools under a single provider namespace.
3. WHEN a Provider re-uploads an updated spec, THE Generation_Engine SHALL generate new versions only for modified endpoints.
4. THE Registry SHALL validate all published Tool_Definitions conform to MCP tool schema before accepting.
5. IF any Tool_Definition fails MCP schema validation, THE Registry SHALL reject the entire publication and return list of non-conforming tools.
6. WHEN publication succeeds, THE Registry SHALL return summary with count published, capability IDs, and MCP server endpoint URL within 3 seconds.

### Requirement 8: Capability Invocation
**User Story:** As an Agent, I want to invoke a discovered capability through the CapabilityOS execution layer.

**Acceptance Criteria:**
1. WHEN an Agent submits an invocation request with valid capability ID and input parameters, THE Execution_Wrapper SHALL forward to underlying API and return response within API response time + 500ms overhead, max 30s total.
2. IF input parameters do not conform to schema, THE Execution_Wrapper SHALL reject with validation error without counting toward invocation counters.
3. IF capability ID not found, THE Execution_Wrapper SHALL return not-found error.
4. WHEN underlying API returns error, THE Execution_Wrapper SHALL transform to structured error object with error code, message, and retry eligibility flag.
5. IF underlying API does not respond within 30 seconds, THE Execution_Wrapper SHALL return timeout error with retry_eligible=true.
6. WHEN invocation succeeds, THE Registry SHALL increment successful invocation counter.
7. WHEN invocation fails, THE Registry SHALL increment failed counter and recalculate Reliability_Score as successful/(successful+failed).

### Requirement 9: Authentication and Authorization
**User Story:** As a platform operator, I want to secure the CapabilityOS API.

**Acceptance Criteria:**
1. THE API_Gateway SHALL require valid API key or JWT token for all API requests.
2. WHEN request arrives without/with invalid credentials, THE API_Gateway SHALL return 401 with specific reason (missing, malformed, expired, or revoked).
3. THE Registry SHALL enforce that Providers can only modify capabilities they own.
4. IF authenticated Provider attempts to modify a capability they do not own, THE Registry SHALL return 403 Forbidden.
5. THE Registry SHALL allow all authenticated Agents to discover and invoke any published capability.
6. WHEN a Provider registers, THE Registry SHALL issue a unique API key of at least 32 characters.
7. WHEN a JWT token is presented, THE API_Gateway SHALL validate signature, expiration claim, and issuer claim.

### Requirement 10: AWS Infrastructure Deployment
**User Story:** As a platform operator, I want CapabilityOS deployed on AWS using managed services.

**Acceptance Criteria:**
1. THE Registry SHALL use Amazon RDS for PostgreSQL with Multi-AZ deployment, automated daily backups (7-day retention), 99.95% availability target.
2. THE API_Gateway SHALL use Amazon API Gateway with request throttling at 1000 req/s per API key.
3. THE Generation_Engine SHALL use AWS Lambda (max 300s timeout, reserved concurrency 50) orchestrated by AWS Step Functions (max 600s execution timeout).
4. THE Generation_Engine SHALL store OpenAPI specs and artifacts in Amazon S3 with server-side encryption and bucket versioning.
5. THE Registry SHALL use Amazon OpenSearch Service for capability metadata indexing and semantic search.
6. THE system SHALL use AWS CDK for all infrastructure-as-code.

### Requirement 11: OpenAPI Specification Parsing
**User Story:** As a developer, I want the system to accurately parse OpenAPI specifications.

**Acceptance Criteria:**
1. THE Generation_Engine SHALL parse OpenAPI 3.0 and 3.1 specs such that every field is represented in the internal model.
2. WHEN parsing, THE Generation_Engine SHALL preserve all endpoint metadata including HTTP method, path, query params, request body schema, response schemas, security requirements.
3. THE Generation_Engine SHALL produce an internal AST serializable back to OpenAPI format passing validation.
4. THE Generation_Engine SHALL ensure round-trip parsing stability: parse(serialize(parse(spec))) == parse(spec).
5. WHEN spec contains polymorphic schemas (oneOf, anyOf, allOf) or circular references, THE Generation_Engine SHALL resolve them correctly.
6. IF spec cannot be parsed, THE Generation_Engine SHALL abort and return error report with location and description per failure.

### Requirement 12: Observability and Logging
**User Story:** As a platform operator, I want comprehensive observability.

**Acceptance Criteria:**
1. THE system SHALL emit structured JSON logs for all API requests, generation workflow steps, and capability invocations to CloudWatch Logs with: timestamp, request_id, trace_id, log_level, event_type, message.
2. THE system SHALL publish custom CloudWatch metrics (60s aggregation): API request count, API latency (p50/p95/p99), generation success rate, invocation success rate, Registry capability count.
3. WHEN any API endpoint returns ≥5 5xx errors within 1 minute, THE system SHALL emit CloudWatch alarm to SNS topic within 60 seconds.
4. THE system SHALL trace all requests via AWS X-Ray with 100% sampling rate.
5. WHEN a generation workflow fails, THE Lambda_Orchestrator SHALL log: failure reason, failed step, input spec identifier.

### Requirement 13: Rate Limiting and Throttling
**User Story:** As a platform operator, I want to enforce rate limits.

**Acceptance Criteria:**
1. THE API_Gateway SHALL enforce per-API-key rate limits of 100 req/s for capability invocations (fixed window, resets every 1s).
2. THE API_Gateway SHALL enforce per-API-key rate limits of 10 req/min for generation requests (fixed window, resets every 60s).
3. WHEN consumer exceeds rate limit, THE API_Gateway SHALL return 429 with Retry-After header.
4. THE API_Gateway SHALL apply burst allowance of up to 200 requests within 1 second on invocation endpoints.
5. THE system SHALL track rate limit consumption per API key and expose via usage endpoint: current count, max allowed, remaining quota, window reset timestamp.
6. THE API_Gateway SHALL include rate limit headers (remaining quota, reset timestamp) in all successful responses.

### Requirement 14: Data Validation and Schema Enforcement
**User Story:** As a platform operator, I want strict data validation on all inputs.

**Acceptance Criteria:**
1. THE API_Gateway SHALL validate all incoming request bodies against defined JSON schemas before forwarding.
2. WHEN request body fails schema validation, THE API_Gateway SHALL return 400 with list of up to 20 validation errors (field path + violation description each).
3. THE Registry SHALL enforce capability names: 1-128 chars, only alphanumeric/hyphens/underscores, starting with alphanumeric.
4. THE Registry SHALL enforce capability descriptions: 1-1024 chars.
5. THE Generation_Engine SHALL reject user-provided strings containing executable code, script tags, SQL keywords, or OS command sequences.
6. IF name or description violates constraints, THE Registry SHALL return 400 indicating which fields failed and applicable constraints.

### Requirement 15: Extensibility for Future Versions
**User Story:** As a platform architect, I want the MVP architecture to support future additions.

**Acceptance Criteria:**
1. THE Registry SHALL publish EventBridge event for each capability lifecycle transition within 5 seconds: payload contains capability_id, event_type, timestamp, actor_id, metadata JSON.
2. THE Registry data model SHALL include an extensible metadata field (JSON column, max 16 KB) per capability.
3. THE Generation_Engine SHALL define a plugin interface for input adapters requiring: validate_input, extract_endpoints, produce_tool_descriptors.
4. THE system SHALL persist invocation tracking data in a separate data store accessible through a distinct API endpoint.
5. THE system SHALL deploy Registry, Generation_Engine, and Execution_Wrapper as independently deployable services with versioned API contracts.
