-- =============================================================================
-- Migration: 001_initial_schema
-- Description: Create the full CapabilityOS PostgreSQL schema
--              (providers, api_keys, openapi_specs, capabilities,
--               capability_versions, invocation_records, tags, capability_tags)
-- Date: YYYY-MM-DD
-- =============================================================================

-- ---------------------------------------------------------------------------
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
-- openapi_specs  (must exist before capabilities references it)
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
-- invocation_records  (separate from capability metadata per Requirement 15.4)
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
    ON capability_tags(tag_id);
