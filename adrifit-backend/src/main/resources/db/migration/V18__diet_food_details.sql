-- =============================================================================
-- V18 · Diet foods picked from the food catalog (V17) keep the product's brand and the supermarket
-- where it was seen, and alternatives get their own kcal and macros (shown next to them; the meal,
-- day and diet totals still count only the main foods).
-- Portable SQL: PostgreSQL and H2 (PostgreSQL mode).
-- =============================================================================

ALTER TABLE diet_alternatives ADD COLUMN IF NOT EXISTS calories NUMERIC(7,2);
ALTER TABLE diet_alternatives ADD COLUMN IF NOT EXISTS protein_grams NUMERIC(6,2);
ALTER TABLE diet_alternatives ADD COLUMN IF NOT EXISTS carbs_grams NUMERIC(6,2);
ALTER TABLE diet_alternatives ADD COLUMN IF NOT EXISTS fat_grams NUMERIC(6,2);
ALTER TABLE diet_alternatives ADD COLUMN IF NOT EXISTS brand VARCHAR(200);
ALTER TABLE diet_alternatives ADD COLUMN IF NOT EXISTS supermarket VARCHAR(200);

ALTER TABLE diet_foods ADD COLUMN IF NOT EXISTS brand VARCHAR(200);
ALTER TABLE diet_foods ADD COLUMN IF NOT EXISTS supermarket VARCHAR(200);
