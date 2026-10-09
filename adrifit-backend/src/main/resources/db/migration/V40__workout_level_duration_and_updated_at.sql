-- Routine library (cards "Intermedio · 8 semanas", "Editada hace 2 días"): level and duration of each
-- routine, both optional, and the date of its last save. Routines written before this version count
-- as last edited when they were created. Nothing is deleted.
ALTER TABLE workouts ADD COLUMN level VARCHAR(20);
ALTER TABLE workouts ADD CONSTRAINT ck_workouts_level CHECK (level IN ('BEGINNER', 'INTERMEDIATE', 'ADVANCED'));
ALTER TABLE workouts ADD COLUMN duration_weeks INTEGER;
ALTER TABLE workouts ADD COLUMN updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL;
UPDATE workouts SET updated_at = created_at;
