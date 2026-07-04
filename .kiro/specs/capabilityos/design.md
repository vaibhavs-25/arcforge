# Design Document: CapabilityOS

## Overview
CapabilityOS is an AWS-native infrastructure layer enabling AI agents to discover, generate, and invoke capabilities on demand. It provides a full control plane between AI agents and enterprise APIs, containing capability discovery, permission engines, execution gateways, observability, and schema testing.

---

## 1. High-Level Architecture

```
                 SaaS Company
                      |
             API Ingestion Layer
                      |
          Capability Extraction Engine
                      |
              Capability Registry
                      |
        -----------------------------
        |                           |
 MCP Generation Service       Policy Engine
        |                           |
        -----------------------------
                      |
                Agent Gateway
                      |
                 External APIs
                      |
              Observability Layer
```

---

## 2. System Components

| Component | Technology | Responsibility |
|---|---|---|
| API Gateway | AWS API Gateway | Auth, rate limiting, request validation, routing |
| Registry Service | Lambda (Node.js 22, TypeScript) | Capability CRUD, search, version management |
| Generation Orchestrator | Step Functions | Multi-step generation workflow coordination |
| Spec Validator | Lambda (Node.js 22, TypeScript) | OpenAPI/Swagger spec validation and size checks |
| Spec Parser | Lambda (Node.js 22, TypeScript) | AST construction, $ref resolution, schema normalization |
| MCP Generator | Lambda (Node.js 22, TypeScript) | Tool definition + execution wrapper generation (with risk classification) |
| Publisher | Lambda (Node.js 22, TypeScript) | Artifact packaging, registry publication, DB schema updates |
| Execution Proxy (Agent Gateway) | Lambda (Node.js 22, TypeScript) | Intercepts calls, checks policy engine, proxies request, logs events |
| Permission Engine | Lambda (Node.js 22, TypeScript) | RBAC + ABAC policy evaluation for agent tool calls |
| Observability Service | Lambda (Node.js 22, TypeScript) | Dashboard API, invocation telemetry, reliability metrics |
| Testing Service | Lambda (Node.js 22, TypeScript) | API validation and MCP schema compliance testing |

---

## 3. API Routes

### Registry API
```
POST   /v1/capabilities                    # Register capability
GET    /v1/capabilities                    # Search capabilities
GET    /v1/capabilities/{id}               # Get capability details
GET    /v1/capabilities/{id}/versions      # List versions
POST   /v1/capabilities/{id}/versions      # Publish new version
PATCH  /v1/capabilities/{id}/versions/{v}  # Update version status
DELETE /v1/capabilities/{id}               # Deactivate capability
```

### Generation API
```
POST   /v1/generate                        # Start generation pipeline
GET    /v1/generate/{execution_id}         # Get generation status
```

### Invocation API (Agent Gateway)
```
POST   /v1/invoke/{capability_id}          # Invoke a capability (runs policies)
```

### Permission Engine API
```
POST   /v1/policies                        # Create policy
GET    /v1/policies                        # List policies for organization
GET    /v1/policies/{id}                   # Get policy details
PATCH  /v1/policies/{id}                   # Update policy
DELETE /v1/policies/{id}                   # Delete policy
```

### Observability API
```
GET    /v1/dashboard/agents                # List active agents + summary
GET    /v1/dashboard/agents/{agentId}      # Get agent timeline
GET    /v1/dashboard/capabilities/{id}/usage # Get capability usage & reliability
GET    /v1/dashboard/blocked               # Get log of blocked calls
```

### Testing API
```
POST   /v1/test/capability/{id}            # Run API validation test
POST   /v1/test/mcp/{id}                   # Run MCP schema compliance test
GET    /v1/test/capability/{id}/report     # Get last test run report
```

### Operations API
```
GET    /v1/usage                           # Rate limit usage for caller
GET    /v1/health                          # Health check
```

---

## 4. Database Schema (PostgreSQL DDL)

```sql
-- Providers table
CREATE TABLE providers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(256) NOT NULL,
    email VARCHAR(256) NOT NULL UNIQUE,
    organization VARCHAR(256),
    permissions JSONB NOT NULL DEFAULT '["register", "update", "deprecate", "delete"]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- API Keys table
CREATE TABLE api_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id UUID NOT NULL REFERENCES providers(id),
    key_hash VARCHAR(128) NOT NULL,
    key_prefix VARCHAR(8) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'revoked', 'expired')),
    permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
);

-- OpenAPI Specs table
CREATE TABLE openapi_specs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id UUID NOT NULL REFERENCES providers(id),
    title VARCHAR(256) NOT NULL,
    s3_key VARCHAR(1024) NOT NULL,
    content_type VARCHAR(32) NOT NULL
        CHECK (content_type IN ('application/json', 'application/yaml')),
    file_size_bytes INT NOT NULL CHECK (file_size_bytes <= 10485760),
    validation_status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (validation_status IN ('pending', 'valid', 'invalid')),
    parsed_model_ref JSONB,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Capabilities table
CREATE TABLE capabilities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id UUID NOT NULL REFERENCES providers(id),
    name VARCHAR(128) NOT NULL CHECK (name ~ '^[a-zA-Z0-9][a-zA-Z0-9_-]*$'),
    description VARCHAR(1024) NOT NULL CHECK (char_length(description) >= 1),
    input_schema JSONB NOT NULL,
    output_schema JSONB NOT NULL,
    invocation_method JSONB NOT NULL,
    current_version INT NOT NULL DEFAULT 1,
    reliability_score FLOAT NOT NULL DEFAULT 1.0
        CHECK (reliability_score >= 0.0 AND reliability_score <= 1.0),
    maintenance_status VARCHAR(16) NOT NULL DEFAULT 'active'
        CHECK (maintenance_status IN ('active', 'deprecated', 'retired')),
    category VARCHAR(128),
    spec_id UUID REFERENCES openapi_specs(id),
    metadata JSONB DEFAULT '{}'::jsonb CHECK (pg_column_size(metadata) <= 16384),
    risk_level VARCHAR(8) NOT NULL DEFAULT 'low' CHECK (risk_level IN ('low', 'medium', 'high')),
    requires_approval BOOLEAN NOT NULL DEFAULT false,
    successful_invocations BIGINT NOT NULL DEFAULT 0,
    failed_invocations BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(provider_id, name)
);

-- Capability Versions table
CREATE TABLE capability_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    capability_id UUID NOT NULL REFERENCES capabilities(id),
    version_number INT NOT NULL,
    input_schema JSONB NOT NULL,
    output_schema JSONB NOT NULL,
    invocation_method JSONB NOT NULL,
    maintenance_status VARCHAR(16) NOT NULL DEFAULT 'active'
        CHECK (maintenance_status IN ('active', 'deprecated', 'retired')),
    changelog TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(capability_id, version_number)
);

-- Policies table
CREATE TABLE policies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    agent_id VARCHAR(256), -- NULL = applies to all agents
    capability_pattern VARCHAR(256) NOT NULL,
    effect VARCHAR(8) NOT NULL CHECK (effect IN ('allow', 'deny')),
    conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
    requires_approval BOOLEAN NOT NULL DEFAULT false,
    description VARCHAR(512),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Invocation records table
CREATE TABLE invocation_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    capability_id UUID NOT NULL,
    caller_id UUID NOT NULL,
    version_number INT NOT NULL,
    status VARCHAR(16) NOT NULL CHECK (status IN ('success', 'failure', 'timeout', 'rejected')),
    latency_ms INT,
    error_code VARCHAR(64),
    agent_id VARCHAR(256),
    policy_decision VARCHAR(20) CHECK (policy_decision IN ('allow', 'deny', 'approval_required', 'no_policy')),
    parameters JSONB,
    invoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Test runs table
CREATE TABLE test_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    capability_id UUID NOT NULL REFERENCES capabilities(id) ON DELETE CASCADE,
    test_type VARCHAR(32) NOT NULL CHECK (test_type IN ('api_validation', 'mcp_compliance')),
    status VARCHAR(16) NOT NULL CHECK (status IN ('passed', 'failed', 'error')),
    report JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

## 5. Key Algorithms

### Risk Level Classification
The generation engine classifies the risk level of capability endpoints using heuristic rules:
- `DELETE` HTTP method → always `high` risk (requires approval).
- `POST`/`PATCH`/`PUT` with payment-related parameters or paths → `medium` risk.
- `GET`/`HEAD`/`OPTIONS` → `low` risk.

### Policy Engine Priorities
When evaluating multiple matching policies for a tool execution:
- `DENY` takes absolute precedence.
- If no deny match, `APPROVAL_REQUIRED` is matched next.
- If no approval match, `ALLOW` is matched.
- If no policies match at all, the engine returns `NO_POLICY`.
