-- Client's file (mockup 06): target weight of the client, set by the trainer from the header of the
-- file ("Peso 66,8 kg -1,6 · Objetivo 65 kg") and drawn as a dashed line under the weight. Optional:
-- clients created before this version have none. Nothing is deleted.
-- Portable SQL: PostgreSQL and H2 (PostgreSQL mode).
ALTER TABLE clients ADD COLUMN target_weight_kg DECIMAL(5, 1);
ALTER TABLE clients ADD CONSTRAINT ck_clients_target_weight CHECK (
    target_weight_kg IS NULL OR target_weight_kg BETWEEN 20 AND 400
);
