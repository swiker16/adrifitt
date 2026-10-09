-- =============================================================================
-- V62 · Questionnaires sent to clients the trainer created by hand: they are stored as leads linked to
-- the client (same questionnaire flow and view), but they are not requests to decide, so the list,
-- counters and "Hoy" leave them out. Portable SQL: PostgreSQL and H2 (PostgreSQL mode).
-- =============================================================================

ALTER TABLE leads ADD COLUMN IF NOT EXISTS for_client BOOLEAN DEFAULT FALSE NOT NULL;
