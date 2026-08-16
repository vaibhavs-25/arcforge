-- =============================================================================
-- Migration: 006_harden_guardrails
-- Description: Hardens agent governance based on community security feedback.
--   1. artifact_hash: binds an approval to the exact tool that was reviewed,
--      closing a TOCTOU gap where a tool could be re-registered with different
--      semantics after approval.
--   2. velocity (on policies): rolling-window spend/count budgets, so many small
--      calls cannot bypass a per-transaction cap.
--   3. amount + idempotency_key (on invocation_records): cumulative spend
--      tracking and safe, non-duplicating retries.
--   4. approvals table: approvals bound to an artifact hash.
-- =============================================================================

ALTER TABLE capabilities        ADD COLUMN IF NOT EXISTS artifact_hash VARCHAR(64);
ALTER TABLE capability_versions ADD COLUMN IF NOT EXISTS artifact_hash VARCHAR(64);

ALTER TABLE policies ADD COLUMN IF NOT EXISTS velocity JSONB;

ALTER TABLE invocation_records ADD COLUMN IF NOT EXISTS amount          NUMERIC;
ALTER TABLE invocation_records ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(255);

CREATE UNIQUE INDEX IF NOT EXISTS idx_invocation_idempotency
    ON invocation_records(capability_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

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
    WHERE status = 'approved';
