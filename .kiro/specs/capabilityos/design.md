# Design Document: CapabilityOS

## Overview
CapabilityOS is an AWS-native infrastructure layer enabling AI agents to discover, generate, and invoke capabilities on demand. The MVP delivers two core subsystems:
1. **Capability Registry** — A searchable database backed by PostgreSQL and OpenSearch
2. **Capability Generation Engine** — An LLM-orchestrated pipeline (Step Functions + Lambda) accepting OpenAPI 3.x specifications

## Design Goals
- **Low Latency**: Registry queries < 500ms, registration < 3s, generation < 60s
- **Scalability**: Horizontal scaling via Lambda concurrency and RDS read replicas
- **Extensibility**: Plugin interface for future input adapters
- **Observability**: Full distributed tracing (X-Ray), structured logging (CloudWatch), custom metrics
- **Security**: API key / JWT authentication, ownership-based authorization, input sanitization

## Non-Goals (MVP)
- Multi-region deployment
- Self-healing capabilities (Version 2+)
- Website-to-tool generation (Version 2+)
- Real-time capability monitoring dashboard (Version 2+)

## Architecture

### Component Overview

| Component | Technology | Responsibility |
|---|---|---|
| API Gateway | AWS API Gateway | Auth, rate limiting, request validation, routing |
| Registry Service | Lambda (Node.js 22, TypeScript) | Capability CRUD, search, version management |
| Generation Orchestrator | Step Functions | Multi-step generation workflow coordination |
| Spec Validator | Lambda (Node.js 22, TypeScript) | OpenAPI spec validation and size checks |
| Spec Parser | Lambda (Node.js 22, TypeScript) | AST construction, $ref resolution, schema normalization |
| MCP Generator | Lambda (Node.js 22, TypeScript) | Tool definition + execution wrapper generation |
| Publisher | Lambda (Node.js 22, TypeScript) | Artifact packaging, registry publication |
| Execution Proxy | Lambda (Node.js 22, TypeScript) | Schema validation, request forwarding, error mapping |
| Event Publisher | EventBridge | Lifecycle event distribution |

### API Interface Specification

**Registry API:**
```
POST   /v1/capabilities                    # Register capability
GET    /v1/capabilities                    # Search capabilities
GET    /v1/capabilities/{id}               # Get capability details
GET    /v1/capabilities/{id}/versions      # List versions
POST   /v1/capabilities/{id}/versions      # Publish new version
PATCH  /v1/capabilities/{id}/versions/{v}  # Update version status
DELETE /v1/capabilities/{id}               # Deactivate capability
```

**Generation API:**
```
POST   /v1/generate                        # Start generation pipeline
GET    /v1/generate/{execution_id}         # Get generation status
```

**Invocation API:**
```
POST   /v1/invoke/{capability_id}          # Invoke a capability
```

**Operations API:**
```
GET    /v1/usage                           # Rate limit usage for caller
GET    /v1/health                          # Health check
```

## Data Models

### PostgreSQL Schema (DDL)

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
CREATE INDEX idx_api_keys_hash ON api_keys(key_hash) WHERE status = 'active';
CREATE INDEX idx_api_keys_provider ON api_keys(provider_id);

-- Capabilities table
CREATE TABLE capabilities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id UUID NOT NULL REFERENCES providers(id),
    name VARCHAR(128) NOT NULL
        CHECK (name ~ '^[a-zA-Z0-9][a-zA-Z0-9_-]*$'),
    description VARCHAR(1024) NOT NULL
        CHECK (char_length(description) >= 1),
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
    metadata JSONB DEFAULT '{}'::jsonb
        CHECK (pg_column_size(metadata) <= 16384),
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

-- OpenAPI Specs table
CREATE TABLE openapi_specs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id UUID NOT NULL REFERENCES providers(id),
    title VARCHAR(256) NOT NULL,
    s3_key VARCHAR(1024) NOT NULL,
    content_type VARCHAR(32) NOT NULL
        CHECK (content_type IN ('application/json', 'application/yaml')),
    file_size_bytes INT NOT NULL
        CHECK (file_size_bytes <= 10485760),
    validation_status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (validation_status IN ('pending', 'valid', 'invalid')),
    parsed_model_ref JSONB,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Invocation tracking (separate data store per Requirement 15.4)
CREATE TABLE invocation_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    capability_id UUID NOT NULL,
    caller_id UUID NOT NULL,
    version_number INT NOT NULL,
    status VARCHAR(16) NOT NULL
        CHECK (status IN ('success', 'failure', 'timeout', 'rejected')),
    latency_ms INT,
    error_code VARCHAR(64),
    invoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tags
CREATE TABLE tags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(64) NOT NULL UNIQUE,
    category VARCHAR(64)
);

CREATE TABLE capability_tags (
    capability_id UUID NOT NULL REFERENCES capabilities(id),
    tag_id UUID NOT NULL REFERENCES tags(id),
    PRIMARY KEY (capability_id, tag_id)
);
```

### OpenSearch Index Mapping

```json
{
  "capability_index": {
    "mappings": {
      "properties": {
        "capability_id": { "type": "keyword" },
        "name": { "type": "text", "analyzer": "standard" },
        "description": { "type": "text", "analyzer": "standard" },
        "description_vector": {
          "type": "knn_vector",
          "dimension": 1536,
          "method": {
            "name": "hnsw",
            "engine": "nmslib",
            "space_type": "cosinesimil"
          }
        },
        "provider_id": { "type": "keyword" },
        "category": { "type": "keyword" },
        "tags": { "type": "keyword" },
        "maintenance_status": { "type": "keyword" },
        "reliability_score": { "type": "float" },
        "created_at": { "type": "date" }
      }
    }
  }
}
```

## Key Algorithms

### Tool Name Derivation

```typescript
function deriveToolName(endpoint: EndpointDefinition): string {
  // Priority: operationId > method + path segments
  let name: string;
  if (endpoint.operationId) {
    // Convert camelCase/PascalCase to snake_case
    name = endpoint.operationId
      .replace(/(?<!^)(?=[A-Z])/g, '_')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_');
  } else {
    const pathParts = endpoint.path
      .split('/')
      .filter(p => p && !p.startsWith('{'));
    name = `${endpoint.method.toLowerCase()}_${pathParts.join('_')}`
      .replace(/[^a-z0-9_]/g, '_');
  }
  return name.slice(0, 64).replace(/_+$/, '');
}
```

### Reliability Score Calculation

```typescript
function calculateReliabilityScore(successful: number, failed: number): number {
  const total = successful + failed;
  if (total === 0) return 1.0;
  return Math.round((successful / total) * 10000) / 10000;
}
```

### Semantic Search with Hybrid Scoring

```typescript
async function hybridSearch(
  query: string,
  filters: SearchFilters,
  page: number,
  pageSize: number
): Promise<CapabilitySearchResult[]> {
  // Final score = 0.4 * bm25_normalized + 0.6 * cosine_similarity
  // Filter results with similarity < 0.7
}
```

## Component Interface Signatures

### Registry Service

```typescript
// src/registry/handler.ts
import { z } from 'zod';

const CapabilityCreateRequest = z.object({
  name: z.string().min(1).max(128).regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/),
  description: z.string().min(1).max(1024),
  inputSchema: z.record(z.unknown()),   // Valid JSON Schema, max 1MB
  outputSchema: z.record(z.unknown()),  // Valid JSON Schema
  invocationMethod: z.record(z.unknown()),
  category: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

const CapabilityResponse = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string(),
  inputSchema: z.record(z.unknown()),
  outputSchema: z.record(z.unknown()),
  invocationMethod: z.record(z.unknown()),
  providerId: z.string().uuid(),
  version: z.number().int(),
  reliabilityScore: z.number(),
  maintenanceStatus: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const SearchRequest = z.object({
  query: z.string().min(1).max(500),   // non-whitespace-only
  provider: z.string().uuid().optional(),
  category: z.string().optional(),
  minReliability: z.number().min(0).max(1).optional(),
  status: z.string().optional(),
  page: z.number().int().default(1),
  pageSize: z.number().int().max(50).default(20),
});

export async function registerCapability(request: z.infer<typeof CapabilityCreateRequest>, providerId: string): Promise<z.infer<typeof CapabilityResponse>> { ... }
export async function searchCapabilities(request: z.infer<typeof SearchRequest>): Promise<SearchResponse> { ... }
export async function getCapability(capabilityId: string, version?: number): Promise<z.infer<typeof CapabilityResponse>> { ... }
export async function publishVersion(capabilityId: string, providerId: string, request: VersionCreateRequest): Promise<VersionResponse> { ... }
export async function deprecateVersion(capabilityId: string, version: number, providerId: string): Promise<void> { ... }
```

### Generation Engine

```typescript
// src/generation/validator.ts
export async function validateOpenApiSpec(specContent: Buffer, contentType: 'application/json' | 'application/yaml'): Promise<ValidationResult> { ... }

// src/generation/parser.ts
export async function parseOpenApiSpec(specId: string): Promise<ParsedSpec> { ... }
export function serializeToOpenApi(parsed: ParsedSpec): Record<string, unknown> { ... }

// src/generation/mcpGenerator.ts
export async function generateMcpServer(parsedSpec: ParsedSpec, providerId: string): Promise<GeneratedArtifact> { ... }
export function generateExecutionWrapper(endpoint: EndpointDefinition, security: SecurityScheme): string { ... }

// src/generation/publisher.ts
export async function publishCapabilities(artifact: GeneratedArtifact, providerId: string, specTitle: string): Promise<PublicationResult> { ... }
```

### Execution Proxy

```typescript
// src/execution/handler.ts
export async function invokeCapability(request: InvocationRequest, callerId: string): Promise<InvocationResponse | InvocationError> { ... }
export async function validateInvocationInput(parameters: Record<string, unknown>, schema: Record<string, unknown>): Promise<string[]> { ... }
```

### Authentication Module

```typescript
// src/auth/authenticator.ts
export async function authenticateRequest(authorizationHeader: string): Promise<AuthContext> { ... }
export async function authorizeAction(authContext: AuthContext, resourceId: string, action: string): Promise<boolean> { ... }
export async function issueApiKey(providerId: string): Promise<string> { ... }
```

## Generation Pipeline Flow

Step Functions state machine steps:
1. **Validate Lambda** — Schema validation + size check → Store validated spec in S3
2. **Parse Lambda** — Build internal AST → Resolve $ref references → Store parsed model in S3
3. **Generate Lambda** — Generate tool definitions + execution wrappers → Package artifact → Store in S3
4. **Publish Lambda** — Register all tool definitions in Registry → Return summary
5. **Cleanup Lambda** — On failure: remove partial artifacts from S3, log failure details

## Error Response Format

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable description",
    "details": [
      {
        "field": "field.path",
        "message": "Specific violation"
      }
    ],
    "request_id": "uuid",
    "retry_eligible": false
  }
}
```

## Input Sanitization

Dangerous patterns to reject in user-provided strings:
- Script tags: `<script`
- JavaScript protocol: `javascript:`
- Event handlers: `on\w+=`
- SQL keywords: `DROP TABLE`, `DELETE FROM`, `INSERT INTO`, `UPDATE SET`, `UNION SELECT`
- OS commands: `rm -rf`, `sudo`, `chmod`, `chown`
- Command substitution: `$(`, backtick execution
- Pipe to command: `| sh`, `| bash`
