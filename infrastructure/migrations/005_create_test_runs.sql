-- =============================================================================
-- Migration: 005_create_test_runs
-- Description: Create the test_runs table to record capability testing results.
-- =============================================================================

CREATE TABLE IF NOT EXISTS test_runs (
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
    ON test_runs(created_at DESC);
