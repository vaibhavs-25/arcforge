# CapabilityOS Requirements Document

## 1. Product Overview

CapabilityOS is an agent infrastructure platform that enables software companies to expose their APIs and internal systems as AI-agent-compatible capabilities. The platform automatically converts existing APIs into MCP-compatible tools while providing discovery, permission management, execution safety, observability, and reliability monitoring.

---

## 2. Target Users

### SaaS Companies
- Expose APIs securely to AI agents.
- Automatically generate and publish MCP interfaces.
- Protect systems with fine-grained access policies.

### AI Agent Developers
- Discover capabilities in a centralized registry.
- Connect agents securely with automated authentication.
- Monitor execution history and troubleshoot tool failures.

### Enterprise AI Governance Teams
- Manage agent permissions (RBAC + ABAC).
- Set up human-in-the-loop approval gates.
- Maintain complete compliance audit trails of all tool execution events.

---

## 3. Functional Requirements

### Module 1: API Ingestion
**Goal:** Ingest and parse APIs from diverse formats into a unified internal model.
- **OpenAPI 3.x Ingestion:** Parse OpenAPI 3.x specifications (JSON or YAML) up to 10 MB. Resolve external `$ref` links within 30 seconds.
- **Swagger 2.x Ingestion:** Parse legacy Swagger 2.x specs and normalize them to the internal endpoint definition format.
- **Postman Collection Ingestion:** Import Postman Collections (v2/v2.1) and map request parameters and authentication formats.
- **Schema Validation:** Perform strict validation of imported schemas, returning precise line numbers and description details on failure.

### Module 2: Capability Extraction Engine
**Goal:** Transform raw API endpoints into semantic, agent-understandable capabilities.
- **Metadata Generation:** Auto-generate descriptive names, parameters, examples, and descriptions optimized for LLM tool call accuracy.
- **Risk Classification:** Classify capabilities into risk levels:
  - `low`: Read-only queries (e.g. GET).
  - `medium`: State-modifying requests (e.g. POST/PUT/PATCH).
  - `high`: Destructive endpoints (e.g. DELETE) or sensitive actions.
- **Approval Flagging:** Flag capabilities that require explicit human-in-the-loop approval before invocation.

### Module 3: MCP Generator
**Goal:** Automatically compile capability schemas into deployable Model Context Protocol (MCP) servers.
- **Deterministic Compilation:** Compile schemas to standalone JavaScript/TypeScript MCP server code.
- **Auth Handling:** Embed authentication configurations (API key forwarding, bearer tokens, custom headers).
- **Execution wrappers:** Bundle error mapping and input/output transformations directly into the server wrapper.

### Module 4: Capability Registry
**Goal:** Central directory for publishing, managing, and discovering capabilities.
- **Publish & Deactivate:** Enable providers to publish capabilities and version endpoints.
- **Metadata Storage:** Store schemas, descriptions, risk levels, and version histories in a relational DB.
- **Discovery Search:** Support vector semantic and prefix text searches with high performance (<500ms).
- **Organization-level Isolation:** Isolate registry data across multiple organizations.

### Module 5: Permission Engine
**Goal:** Guard capability access with advanced security policies.
- **Role-Based Access Control (RBAC):** Evaluate permissions based on caller identity and assigned roles.
- **Attribute-Based Access Control (ABAC):** Evaluate conditions on invocation parameters (e.g. `amount < 500`).
- **Approval Workflows:** Flag executions that need human approval, returning an `approval_required` decision to the caller.
- **Evaluation Priority:** Strict enforcement priority: `DENY` > `APPROVAL_REQUIRED` > `ALLOW` > `NO_POLICY`.

### Module 6: Agent Gateway
**Goal:** Safe gateway and execution proxy between AI agents and external endpoints.
- **Policy Check Integration:** Intercept invocations to evaluate permission engine policies before executing.
- **Circuit Breaker:** Automatically block downstream calls to capabilities showing high error rates.
- **Telemetry logging:** Capture latency, request/response payloads, and policy decisions.

### Module 7: Observability
**Goal:** Monitor and log agent tool usage.
- **Audit Trails:** Record 100% of invocations with status (`success`, `failure`, `timeout`, `rejected`), error codes, and parameters.
- **Observability Dashboard APIs:**
  - `GET /v1/dashboard/agents` — summary of active agents.
  - `GET /v1/dashboard/agents/{agentId}` — timeline of tools, decisions, and outcomes.
  - `GET /v1/dashboard/capabilities/{id}/usage` — reliability metrics and stats.
  - `GET /v1/dashboard/blocked` — audit log of blocked calls.
- **CloudWatch Metrics:** Send request count, latencies, generation success rates, and alarm on abnormal failures.

### Module 8: Testing
**Goal:** Validate generated capability contracts.
- **API Schema Validation:** Test capability calls against target APIs and validate responses against schemas using `ajv`.
- **MCP Compliance:** Verify generated tools conform to standard MCP specifications (names, schema constraints).
- **Test Run Logs:** Store testing reports with exact validation errors, response codes, and status logs.

---

## 4. Non-Functional Requirements

### Security
- Secure API key issuance (SHA-256 hashes in DB) and JWT signature verification.
- Enforce organization-level access boundaries across all services.

### Reliability
- Automatic query execution retries and circuit breaker protection.
- High database availability target (99.95% via RDS Multi-AZ).

### Scalability
- Serverless Lambda compute scaling up to millions of requests.
- Low latency queries on Registry via hybrid OpenSearch indexes.
