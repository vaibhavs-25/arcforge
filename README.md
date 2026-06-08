# CapabilityOS

AWS-native infrastructure layer enabling AI agents to discover, generate, and invoke capabilities on demand.

## Architecture Overview

CapabilityOS consists of three independently deployable services:

| Service | Description |
|---|---|
| **Registry** | Searchable capability database (PostgreSQL + OpenSearch) |
| **Generation Engine** | LLM-orchestrated pipeline (Step Functions + Lambda) turning OpenAPI specs into MCP servers |
| **Execution Proxy** | Validates, forwards, and tracks capability invocations |

All infrastructure is defined as code using **AWS CDK** (TypeScript). All Lambda functions run on **Node.js 22**.

---

## Prerequisites

| Tool | Version | Install |
|---|---|---|
| Node.js | ≥ 22 LTS | https://nodejs.org |
| npm | ≥ 10 | bundled with Node |
| AWS CLI | ≥ 2.x | https://aws.amazon.com/cli/ |
| AWS CDK CLI | 2.170.0 | `npm install -g aws-cdk` |
| TypeScript | ≥ 5.7 | installed via `npm install` |
| An AWS account | — | with admin/deploy permissions |

---

## Local Setup

```bash
# 1. Clone / unzip the project
cd capabilityOs

# 2. Install all Node dependencies (dev + prod)
npm install

# 3. Compile TypeScript (optional — CDK and vitest do this on-the-fly)
npm run build

# 4. Run the test suite
npm test
```

---

## AWS Credentials

Configure credentials for the target AWS account before deploying:

```bash
# Option A — named profile
aws configure --profile capabilityos-deploy

# Option B — environment variables
export AWS_ACCESS_KEY_ID=...
export AWS_SECRET_ACCESS_KEY=...
export AWS_DEFAULT_REGION=us-east-1
```

---

## Bootstrap CDK (one-time per account/region)

CDK requires a bootstrap stack the first time you deploy to a given account + region:

```bash
cdk bootstrap aws://<ACCOUNT_ID>/<REGION>
# e.g.
cdk bootstrap aws://123456789012/us-east-1
```

---

## Deployment Order

The CDK app is split into four stacks that must be deployed in dependency order.
Deploy each stack separately so that outputs (VPC IDs, secrets ARNs, etc.) are
available as inputs to the next.

### Step 1 — Network & Database (task 1.2)

```bash
cdk deploy CapabilityOS-Network --require-approval never
```

Provisions:
- VPC with private/public subnets across two AZs
- RDS PostgreSQL (Multi-AZ, 7-day backups)
- Secrets Manager secret for DB credentials

### Step 2 — Storage & Search (task 1.3)

```bash
cdk deploy CapabilityOS-Storage --require-approval never
```

Provisions:
- S3 bucket (server-side AES-256 encryption, versioning)
- OpenSearch domain (kNN plugin, `capability_index` mapping)
- EventBridge custom event bus
- SNS alarm topic

### Step 3 — API Gateway (task 1.4)

```bash
cdk deploy CapabilityOS-Api --require-approval never
```

Provisions:
- REST API Gateway with request validators
- Usage plans + API keys
- Per-key throttling: 1000 req/s (invocations), 10 req/min (generation)

### Step 4 — Lambda & Step Functions (task 1.5)

```bash
cdk deploy CapabilityOS-Compute --require-approval never
```

Provisions:
- All Lambda functions (Node.js 22, 300 s timeout, reserved concurrency 50)
- Step Functions state machine (generation pipeline)
- X-Ray tracing on all Lambdas and state machine

### Deploy all at once (after individual stacks have been validated)

```bash
cdk deploy --all --require-approval never
```

---

## Database Schema Migration

After `CapabilityOS-Network` is deployed, run the migration script against the
provisioned RDS instance.  The DB host and credentials are in Secrets Manager.

```bash
# Retrieve the connection string from Secrets Manager
SECRET=$(aws secretsmanager get-secret-value \
  --secret-id CapabilityOS/RDS/Credentials \
  --query SecretString --output text)

DB_HOST=$(echo $SECRET | jq -r .host)
DB_PORT=$(echo $SECRET | jq -r .port)
DB_USER=$(echo $SECRET | jq -r .username)
DB_PASS=$(echo $SECRET | jq -r .password)
DB_NAME=$(echo $SECRET | jq -r .dbname)

# Run migration (requires psql on your machine or a bastion host)
psql "postgresql://$DB_USER:$DB_PASS@$DB_HOST:$DB_PORT/$DB_NAME" \
  -f infrastructure/migrations/001_initial_schema.sql
```

> **Note:** Lambdas run inside the VPC and connect directly; you need a bastion
> host or AWS Systems Manager Session Manager to run `psql` from your laptop.

---

## Environment Variables (Lambda)

Each Lambda function reads the following environment variables (injected by CDK):

| Variable | Description |
|---|---|
| `DB_SECRET_ARN` | Secrets Manager ARN for RDS credentials |
| `OPENSEARCH_ENDPOINT` | OpenSearch domain endpoint URL |
| `SPEC_BUCKET_NAME` | S3 bucket for OpenAPI specs and artifacts |
| `EVENTBRIDGE_BUS_ARN` | EventBridge custom bus ARN |
| `ALARM_SNS_TOPIC_ARN` | SNS topic ARN for 5xx alarms |
| `LOG_LEVEL` | Logging verbosity: `DEBUG`, `INFO` (default), `WARN`, `ERROR` |
| `TRUSTED_JWT_ISSUER` | Trusted JWT issuer URL for API key–less access |

---

## Running Tests

```bash
# All unit + property tests
npm test

# Watch mode (re-runs on file changes)
npm run test:watch

# Coverage report (opens in dist/coverage/index.html)
npm run test:coverage
```

---

## CDK Synth (dry-run)

Validate the CDK app produces valid CloudFormation without touching AWS:

```bash
npm run synth
# or
cdk synth
```

CloudFormation templates are emitted to `cdk.out/`.

---

## Tear Down

```bash
# Destroy all stacks (this deletes ALL resources including the database!)
cdk destroy --all
```

> **Warning:** This is irreversible. The RDS instance has deletion protection
> enabled. You must manually disable it in the AWS console before `cdk destroy`
> can proceed.

---

## Project Structure

```
capabilityOs/
├── infrastructure/
│   ├── bin/
│   │   └── app.ts              # CDK app entry point
│   ├── stacks/
│   │   ├── network-stack.ts    # VPC + RDS  (task 1.2)
│   │   ├── storage-stack.ts    # S3 + OpenSearch + EventBridge  (task 1.3)
│   │   ├── api-stack.ts        # API Gateway  (task 1.4)
│   │   └── compute-stack.ts    # Lambda + Step Functions  (task 1.5)
│   └── migrations/
│       └── 001_initial_schema.sql
├── src/
│   ├── common/          # Shared: errors, logger, constants
│   ├── auth/            # API key + JWT authentication/authorization
│   ├── registry/        # Capability CRUD, search, versioning
│   ├── generation/      # OpenAPI validation, parsing, MCP generation, publication
│   └── execution/       # Invocation proxy + circuit breaker
├── tests/
│   └── common/          # Unit + property tests for common module
├── package.json
├── tsconfig.json
├── vitest.config.ts
└── cdk.json
```

---

## Key Design Decisions

- **ESM throughout** — `"type": "module"` in `package.json`; all imports use `.js` extensions
- **Zod for runtime validation** — all external inputs validated before touching business logic
- **Structured JSON logging** — every log entry includes `timestamp`, `request_id`, `trace_id`, `log_level`, `event_type`, `message` (Req 12.1)
- **Property-based tests via fast-check** — minimum 100 examples per property
- **Atomic publication** — all ToolDefinitions validated before any are committed to the Registry
- **Independent services** — Registry, Generation, and Execution are separately deployable with versioned API contracts (Req 15.5)
