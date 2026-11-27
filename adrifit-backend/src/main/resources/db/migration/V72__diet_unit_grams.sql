-- Weight of one unit of a diet food or alternative ("2 ud" of a 125 g yogurt), so its kcal and macros can be
-- calculated from the values per 100 g and recalculated when the quantity changes. Null: not a counted unit
-- (grams, ml…) or not known. Rows saved before keep it empty: nothing changes for them.
ALTER TABLE diet_foods ADD COLUMN IF NOT EXISTS unit_grams NUMERIC(7, 2);
ALTER TABLE diet_alternatives ADD COLUMN IF NOT EXISTS unit_grams NUMERIC(7, 2);
