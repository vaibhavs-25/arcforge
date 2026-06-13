-- =============================================================================
-- Migration: 002_add_risk_level
-- Description: Add risk_level and requires_approval fields to capabilities.
--              These are populated by the MCP generation pipeline based on
--              heuristic analysis of each endpoint's HTTP method and parameters.
-- =============================================================================

ALTER TABLE capabilities
  ADD COLUMN IF NOT EXISTS risk_level       VARCHAR(8)  NOT NULL DEFAULT 'low'
      CHECK (risk_level IN ('low', 'medium', 'high')),
  ADD COLUMN IF NOT EXISTS requires_approval BOOLEAN    NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_capabilities_risk_level
    ON capabilities(risk_level);
