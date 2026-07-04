-- =============================================================================
-- Migration: 003_add_policies
-- Description: Create the policies table for the Permission Engine.
--              Supports RBAC (agent_id + capability_pattern) and
--              ABAC (conditions JSON array).
-- =============================================================================

CREATE TABLE IF NOT EXISTS policies (
    id                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id     UUID         NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    -- NULL agent_id = applies to all agents in the organization
    agent_id            VARCHAR(256),
    -- Glob-style pattern matched against capability names (e.g. "refund_*", "*")
    capability_pattern  VARCHAR(256) NOT NULL DEFAULT '*',
    -- allow or deny — deny takes precedence over allow
    effect              VARCHAR(8)   NOT NULL CHECK (effect IN ('allow', 'deny')),
    -- ABAC conditions: [{field, operator, value}]
    -- Supported operators: eq, neq, lt, lte, gt, gte, in, not_in
    conditions          JSONB        NOT NULL DEFAULT '[]'::jsonb,
    -- If true, matching call returns 202 Accepted with requiresApproval=true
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
    ON policies(effect);
