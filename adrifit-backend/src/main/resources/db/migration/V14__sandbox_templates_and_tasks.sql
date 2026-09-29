-- Test space also for the routine/diet library and for general tasks (without a client): what the
-- test trainer creates is only his. Existing rows are assigned once on start-up (SandboxAccounts).
ALTER TABLE workouts ADD COLUMN IF NOT EXISTS sandbox BOOLEAN DEFAULT FALSE NOT NULL;
ALTER TABLE diets ADD COLUMN IF NOT EXISTS sandbox BOOLEAN DEFAULT FALSE NOT NULL;
ALTER TABLE trainer_tasks ADD COLUMN IF NOT EXISTS sandbox BOOLEAN DEFAULT FALSE NOT NULL;
