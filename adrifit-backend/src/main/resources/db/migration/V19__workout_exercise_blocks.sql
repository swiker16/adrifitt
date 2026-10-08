-- Typed blocks of a routine exercise (warm-up, normal series, rest-pause, drop set…), stored as JSON
-- text (portable: no jsonb), and its muscle group. Exercises saved before keep blocks_json empty: the
-- API derives their blocks from the legacy columns (sets, reps, warm_up_sets…), which stay filled in.
ALTER TABLE workout_exercises ADD COLUMN IF NOT EXISTS blocks_json TEXT;
ALTER TABLE workout_exercises ADD COLUMN IF NOT EXISTS muscle_group VARCHAR(40);
