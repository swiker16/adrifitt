-- =============================================================================
-- V11 · Payments by bank transfer to the trainer's account: the client says it has made the
-- transfer and the trainer confirms it when the money arrives.
-- Portable SQL: PostgreSQL and H2 (PostgreSQL mode).
-- =============================================================================

ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payments_method;
ALTER TABLE payments ADD CONSTRAINT ck_payments_method
    CHECK (method IS NULL OR method IN ('CARD', 'BIZUM', 'CASH', 'TRANSFER'));

-- When the client said it made the transfer (the trainer still has to confirm it).
ALTER TABLE payments ADD COLUMN IF NOT EXISTS transfer_notified_at TIMESTAMP WITH TIME ZONE;
