-- =============================================================================
-- V69 · Client import (Clientes › Importar): the trainer uploads the Excel template with his clients,
-- routines, diets, supplements and questionnaires. Imported clients get their account without any email;
-- the activation link goes out only when the trainer presses «Enviar» after reviewing everything.
--   imported_at        when the client came in through an import (null = created by hand or from a request)
--   invite_pending     imported and the activation email not sent yet
--   invite_questionnaire initial questionnaire to email together with the activation (optional)
-- Portable SQL: PostgreSQL and H2 (PostgreSQL mode).
-- =============================================================================

ALTER TABLE clients ADD COLUMN IF NOT EXISTS imported_at TIMESTAMP;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS invite_pending BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS invite_questionnaire VARCHAR(20);
