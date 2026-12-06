export const MIGRATIONS = [
  {
    name: '001_initial_schema.sql',
    sql: `-- ---------------------------------------------------------------------------
-- providers
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS providers (
    id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    name           VARCHAR(256) NOT NULL,
    email          VARCHAR(256) NOT NULL UNIQUE,
    organization   VARCHAR(256),
    permissions    JSONB        NOT NULL DEFAULT '["register", "update", "deprecate", "delete"]'::jsonb,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- api_keys
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS api_keys (
    id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id  UUID        NOT NULL REFERENCES providers(id),
    key_hash     VARCHAR(128) NOT NULL,
    key_prefix   VARCHAR(8)  NOT NULL,
    status       VARCHAR(16) NOT NULL DEFAULT 'active'
                     CHECK (status IN ('active', 'revoked', 'expired')),
    permissions  JSONB       NOT NULL DEFAULT '[]'::jsonb,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at   TIMESTAMPTZ,
    revoked_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_api_keys_hash
    ON api_keys(key_hash)
    WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_api_keys_provider
    ON api_keys(provider_id);

-- ---------------------------------------------------------------------------
-- openapi_specs
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS openapi_specs (
    id                UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id       UUID         NOT NULL REFERENCES providers(id),
    title             VARCHAR(256) NOT NULL,
    s3_key            VARCHAR(1024) NOT NULL,
    content_type      VARCHAR(32)  NOT NULL
                          CHECK (content_type IN ('application/json', 'application/yaml')),
    file_size_bytes   INT          NOT NULL
                          CHECK (file_size_bytes <= 10485760),
    validation_status VARCHAR(16)  NOT NULL DEFAULT 'pending'
                          CHECK (validation_status IN ('pending', 'valid', 'invalid')),
    parsed_model_ref  JSONB,
    uploaded_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- capabilities
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS capabilities (
    id                      UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_id             UUID          NOT NULL REFERENCES providers(id),
    name                    VARCHAR(128)  NOT NULL
                                CHECK (name ~ '^[a-zA-Z0-9][a-zA-Z0-9_-]*$'),
    description             VARCHAR(1024) NOT NULL
                                CHECK (char_length(description) >= 1),
    input_schema            JSONB         NOT NULL,
    output_schema           JSONB         NOT NULL,
    invocation_method       JSONB         NOT NULL,
    current_version         INT           NOT NULL DEFAULT 1,
    reliability_score       FLOAT         NOT NULL DEFAULT 1.0
                                CHECK (reliability_score >= 0.0 AND reliability_score <= 1.0),
    maintenance_status      VARCHAR(16)   NOT NULL DEFAULT 'active'
                                CHECK (maintenance_status IN ('active', 'deprecated', 'retired')),
    category                VARCHAR(128),
    spec_id                 UUID          REFERENCES openapi_specs(id),
    metadata                JSONB         DEFAULT '{}'::jsonb
                                CHECK (pg_column_size(metadata) <= 16384),
    successful_invocations  BIGINT        NOT NULL DEFAULT 0,
    failed_invocations      BIGINT        NOT NULL DEFAULT 0,
    created_at              TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    UNIQUE(provider_id, name)
);

CREATE INDEX IF NOT EXISTS idx_capabilities_provider
    ON capabilities(provider_id);

CREATE INDEX IF NOT EXISTS idx_capabilities_status
    ON capabilities(maintenance_status);

CREATE INDEX IF NOT EXISTS idx_capabilities_category
    ON capabilities(category);

CREATE INDEX IF NOT EXISTS idx_capabilities_reliability
    ON capabilities(reliability_score);

CREATE INDEX IF NOT EXISTS idx_capabilities_created_at
    ON capabilities(created_at DESC);

-- ---------------------------------------------------------------------------
-- capability_versions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS capability_versions (
    id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    capability_id       UUID        NOT NULL REFERENCES capabilities(id),
    version_number      INT         NOT NULL,
    input_schema        JSONB       NOT NULL,
    output_schema       JSONB       NOT NULL,
    invocation_method   JSONB       NOT NULL,
    maintenance_status  VARCHAR(16) NOT NULL DEFAULT 'active'
                            CHECK (maintenance_status IN ('active', 'deprecated', 'retired')),
    changelog           TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(capability_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_capability_versions_capability
    ON capability_versions(capability_id);

-- ---------------------------------------------------------------------------
-- invocation_records
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invocation_records (
    id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    capability_id    UUID        NOT NULL,
    caller_id        UUID        NOT NULL,
    version_number   INT         NOT NULL,
    status           VARCHAR(16) NOT NULL
                         CHECK (status IN ('success', 'failure', 'timeout', 'rejected')),
    latency_ms       INT,
    error_code       VARCHAR(64),
    invoked_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invocation_records_capability
    ON invocation_records(capability_id);

CREATE INDEX IF NOT EXISTS idx_invocation_records_caller
    ON invocation_records(caller_id);

CREATE INDEX IF NOT EXISTS idx_invocation_records_invoked_at
    ON invocation_records(invoked_at DESC);

-- ---------------------------------------------------------------------------
-- tags
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tags (
    id       UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    name     VARCHAR(64) NOT NULL UNIQUE,
    category VARCHAR(64)
);

-- ---------------------------------------------------------------------------
-- capability_tags
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS capability_tags (
    capability_id UUID NOT NULL REFERENCES capabilities(id),
    tag_id        UUID NOT NULL REFERENCES tags(id),
    PRIMARY KEY (capability_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_capability_tags_tag
    ON capability_tags(tag_id);`
  },
  {
    name: '002_add_risk_level.sql',
    sql: `ALTER TABLE capabilities
  ADD COLUMN IF NOT EXISTS risk_level       VARCHAR(8)  NOT NULL DEFAULT 'low'
      CHECK (risk_level IN ('low', 'medium', 'high')),
  ADD COLUMN IF NOT EXISTS requires_approval BOOLEAN    NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_capabilities_risk_level
    ON capabilities(risk_level);`
  },
  {
    name: '003_add_policies.sql',
    sql: `CREATE TABLE IF NOT EXISTS policies (
    id                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id     UUID         NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    agent_id            VARCHAR(256),
    capability_pattern  VARCHAR(256) NOT NULL DEFAULT '*',
    effect              VARCHAR(8)   NOT NULL CHECK (effect IN ('allow', 'deny')),
    conditions          JSONB        NOT NULL DEFAULT '[]'::jsonb,
    requires_approval   BOOLEAN      NOT NULL DEFAULT false,
    description         VARCHAR(512),
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_policies_organization
    ON policies(organization_id);

CREATE INDEX IF NOT EXISTS idx_policies_agent
    ON policies(agent_id)
    WHERE agent_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_policies_effect
    ON policies(effect);`
  },
  {
    name: '004_enhance_invocation_records.sql',
    sql: `ALTER TABLE invocation_records
  ADD COLUMN IF NOT EXISTS agent_id          VARCHAR(256),
  ADD COLUMN IF NOT EXISTS policy_decision   VARCHAR(20)
      CHECK (policy_decision IN ('allow', 'deny', 'approval_required', 'no_policy')),
  ADD COLUMN IF NOT EXISTS parameters        JSONB;

CREATE INDEX IF NOT EXISTS idx_invocation_records_agent
    ON invocation_records(agent_id)
    WHERE agent_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invocation_records_policy_decision
    ON invocation_records(policy_decision)
    WHERE policy_decision IS NOT NULL;`
  },
  {
    name: '005_create_test_runs.sql',
    sql: `CREATE TABLE IF NOT EXISTS test_runs (
    id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    capability_id  UUID        NOT NULL REFERENCES capabilities(id) ON DELETE CASCADE,
    test_type      VARCHAR(32) NOT NULL CHECK (test_type IN ('api_validation', 'mcp_compliance')),
    status         VARCHAR(16) NOT NULL CHECK (status IN ('passed', 'failed', 'error')),
    report         JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_test_runs_capability
    ON test_runs(capability_id);

CREATE INDEX IF NOT EXISTS idx_test_runs_created_at
    ON test_runs(created_at DESC);`
  },
  {
    name: '006_harden_guardrails.sql',
    sql: `-- Artifact hash binds an approval to the exact tool that was reviewed (TOCTOU).
ALTER TABLE capabilities        ADD COLUMN IF NOT EXISTS artifact_hash VARCHAR(64);
ALTER TABLE capability_versions ADD COLUMN IF NOT EXISTS artifact_hash VARCHAR(64);

-- Rolling-window velocity budget on a policy: {windowSeconds,maxAmount,maxCount,amountField}
ALTER TABLE policies ADD COLUMN IF NOT EXISTS velocity JSONB;

-- Cumulative spend + idempotent retries on invocation records.
ALTER TABLE invocation_records ADD COLUMN IF NOT EXISTS amount          NUMERIC;
ALTER TABLE invocation_records ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(255);

CREATE UNIQUE INDEX IF NOT EXISTS idx_invocation_idempotency
    ON invocation_records(capability_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- Approvals bound to an artifact hash. A changed tool = no matching approval.
CREATE TABLE IF NOT EXISTS approvals (
    id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    capability_id  UUID         NOT NULL REFERENCES capabilities(id) ON DELETE CASCADE,
    agent_id       VARCHAR(256),
    artifact_hash  VARCHAR(64)  NOT NULL,
    status         VARCHAR(16)  NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'revoked')),
    approved_by    VARCHAR(256),
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_approvals_lookup
    ON approvals(capability_id, artifact_hash)
    WHERE status = 'approved';`
  },
  {
    name: '007_capability_enforcement_flags.sql',
    sql: `-- Opt-in, per-capability enforcement flags (default off: existing behavior
-- unchanged). requires_idempotency_key: deny a side-effecting call with no
-- idempotency key. default_deny: deny a call that matched no allow policy
-- (default-deny posture); the POLICY_DEFAULT_DENY env flag does this globally.
ALTER TABLE capabilities
  ADD COLUMN IF NOT EXISTS requires_idempotency_key BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS default_deny             BOOLEAN NOT NULL DEFAULT false;`
  },
  {
    name: '008_default_allow_opt_out.sql',
    sql: `-- The gateway now fails CLOSED: a call that matches no allow policy (NO_POLICY)
-- is denied by default. default_allow is the per-capability opt-out that lets a
-- no-policy call PROCEED (default-allow), mirroring the global POLICY_DEFAULT_ALLOW
-- env flag. default_deny (migration 007) still overrides it: deny beats allow.
-- Default false, so a capability with neither flag is denied under the new posture.
ALTER TABLE capabilities
  ADD COLUMN IF NOT EXISTS default_allow BOOLEAN NOT NULL DEFAULT false;`
  },
  {
    name: '009_bounded_action_claims_v2.sql',
    sql: `-- Bounded action claims v2 (opt-in, additive). requires_claim: when true a
-- call to this capability must carry a declared claim in its body; without one
-- the gateway cannot review the agent's intent and denies with CLAIM_REQUIRED.
-- Default false, mirroring how 008 added default_allow — a capability that does
-- not opt in behaves exactly as before.
ALTER TABLE capabilities
  ADD COLUMN IF NOT EXISTS requires_claim BOOLEAN NOT NULL DEFAULT false;

-- claim_digest binds an approval to the agent's DECLARED INTENT (the canonical
-- SHA-256 of the claim) the same way artifact_hash binds it to the exact tool.
-- An approval granted for one claim therefore does not authorize a different
-- claim: at execution we re-verify claim_digest alongside artifact_hash, and a
-- mismatch is a stale/TOCTOU failure. NULL = approval granted without a claim
-- (backward compatible with existing approvals).
ALTER TABLE approvals
  ADD COLUMN IF NOT EXISTS claim_digest VARCHAR(64);`
  },
  {
    name: '010_server_held_facts.sql',
    sql: `-- Server-held facts (bounded action claims v2, item 5) — opt-in, additive.
-- fact_rules carries a per-capability rule set: WHICH facts to resolve from the
-- customer's system of truth (through a generic FactSource port) and the checks
-- the request must satisfy against those facts. NULL (the default) means the
-- fact-verification stage is skipped entirely, so a capability that does not opt
-- in behaves exactly as before — mirroring how 009 added requires_claim.
--
-- Shape (validated/normalized in code, parseFactRules):
--   [{ "factLookups": [{ "alias", "lookup", "keyField" }],
--      "checks":      [{ "left": <operand>, "op", "right": <operand> }],
--      "onUnverifiable": "review" | "deny" }]
-- where <operand> = { "from": "request"|"context"|"fact"|"const",
--                     "ref"?: string, "value"?: any }.
ALTER TABLE capabilities
  ADD COLUMN IF NOT EXISTS fact_rules JSONB;`
  }
];
