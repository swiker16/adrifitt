-- Pose of each photo sent with the initial questionnaire: FRONT, SIDE, BACK or OTHER (guided slots
-- «Frente», «Perfil», «Espalda» and «Otra»). It goes with the photo to the client's gallery when the
-- request is accepted, so the "before" photos can be compared with the check-ins.
-- Photos sent before this column have none (NULL): they were uploaded without a slot.
ALTER TABLE lead_photos ADD COLUMN IF NOT EXISTS pose VARCHAR(10);
