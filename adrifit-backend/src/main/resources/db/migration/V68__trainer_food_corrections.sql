-- =============================================================================
-- V68 · Corrections of Open Food Facts products: the trainer edits a catalog product (a wrong label) and
-- his version is saved as one of his foods that replaces it. food_products is never changed (a newer
-- extract would overwrite it, and the test space must not change the real one): the inventory and the
-- diet editor's search leave out the catalog products that have a correction in the trainer's space.
-- Deleting the correction brings the original back. One correction per product and space.
-- =============================================================================

ALTER TABLE trainer_foods ADD COLUMN IF NOT EXISTS replaces_food_id BIGINT;
CREATE UNIQUE INDEX IF NOT EXISTS ux_trainer_foods_replaces ON trainer_foods (sandbox, replaces_food_id);
