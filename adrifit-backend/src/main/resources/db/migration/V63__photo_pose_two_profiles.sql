-- Check-in photos: right and left profile (the single SIDE of before stays valid for old photos).
ALTER TABLE progress_photos DROP CONSTRAINT IF EXISTS ck_progress_photos_pose;
ALTER TABLE progress_photos ADD CONSTRAINT ck_progress_photos_pose
    CHECK (pose IN ('FRONT', 'SIDE_RIGHT', 'SIDE_LEFT', 'BACK', 'OTHER', 'SIDE'));
