-- =============================================================================
-- Migration: 004_enhance_invocation_records
-- Description: Add agent identity tracking and policy decision logging to
--              invocation_records. Enables the Observability Dashboard API
--              to report per-agent activity, blocked actions, and decisions.
-- =============================================================================

ALTER TABLE invocation_records
  ADD COLUMN IF NOT EXISTS agent_id          VARCHAR(256),
  ADD COLUMN IF NOT EXISTS policy_decision   VARCHAR(20)
      CHECK (policy_decision IN ('allow', 'deny', 'approval_required', 'no_policy')),
  ADD COLUMN IF NOT EXISTS parameters        JSONB;

CREATE INDEX IF NOT EXISTS idx_invocation_records_agent
    ON invocation_records(agent_id)
    WHERE agent_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invocation_records_policy_decision
    ON invocation_records(policy_decision)
    WHERE policy_decision IS NOT NULL;
