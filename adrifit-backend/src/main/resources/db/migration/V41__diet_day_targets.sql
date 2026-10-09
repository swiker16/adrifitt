-- Diet editor (mockup 09): the target of each day ("1.948 / 1.950 kcal", "Proteína 150 g / 150"), shown
-- next to the day totals while the diet is edited. All four are optional: days written before this
-- version have no target (the editor then shows only the totals). Nothing is deleted.
-- Portable SQL: PostgreSQL and H2 (PostgreSQL mode).
ALTER TABLE diet_days ADD COLUMN target_kcal INTEGER;
ALTER TABLE diet_days ADD COLUMN target_protein_g INTEGER;
ALTER TABLE diet_days ADD COLUMN target_carbs_g INTEGER;
ALTER TABLE diet_days ADD COLUMN target_fat_g INTEGER;
ALTER TABLE diet_days ADD CONSTRAINT ck_diet_days_targets CHECK (
    (target_kcal IS NULL OR target_kcal BETWEEN 0 AND 20000)
    AND (target_protein_g IS NULL OR target_protein_g BETWEEN 0 AND 2000)
    AND (target_carbs_g IS NULL OR target_carbs_g BETWEEN 0 AND 2000)
    AND (target_fat_g IS NULL OR target_fat_g BETWEEN 0 AND 2000)
);
