-- =============================================================================
-- V10 · No local food catalog: foods and their macros come from the USDA FoodData Central API
-- when the trainer builds a diet. Removes the table created by the first version of V9.
-- Portable SQL: PostgreSQL and H2 (PostgreSQL mode).
-- =============================================================================

DROP TABLE IF EXISTS foods;
