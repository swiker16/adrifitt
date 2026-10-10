-- What the trainer tells the client about its supplementation as a whole ("tómalo todo con agua..."),
-- shown above the list in "Mis suplementos". One per client.
CREATE TABLE IF NOT EXISTS client_supplement_notes (
    client_id   BIGINT PRIMARY KEY,
    notes       VARCHAR(2000) NOT NULL,
    updated_at  TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT fk_client_supplement_notes_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE CASCADE
);
