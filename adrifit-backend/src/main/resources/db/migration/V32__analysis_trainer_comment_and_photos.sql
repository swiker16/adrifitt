-- Blood tests (screen 43, "Analíticas" of the client):
-- * trainer_comment: what the trainer tells the client when reviewing it ("Vitamina D algo baja…").
--   Unlike trainer_internal_note (trainer only), the client sees it.
-- * photo_count: the test was sent as photos of the paper sheets (joined into one PDF on the server);
--   null for the PDFs uploaded as they are.
-- Rows already stored keep both empty. Nothing is deleted.

ALTER TABLE client_analyses ADD COLUMN trainer_comment VARCHAR(2000);
ALTER TABLE client_analyses ADD COLUMN photo_count INTEGER;
