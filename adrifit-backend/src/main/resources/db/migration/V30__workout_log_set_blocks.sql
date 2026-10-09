-- Block of each logged set ("Rest-pause 1", "Serie normal 2"…): worked out by the server from the
-- routine when the set is saved, so the history keeps its labels even if the routine changes later.
-- Sets logged before stay without it (the app shows their number, as until now). Nothing is deleted.
ALTER TABLE workout_log_sets ADD COLUMN IF NOT EXISTS block_type VARCHAR(20);
ALTER TABLE workout_log_sets ADD COLUMN IF NOT EXISTS block_index INTEGER;
