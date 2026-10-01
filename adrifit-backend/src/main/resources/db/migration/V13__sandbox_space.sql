-- Test space: test accounts (a trainer and his clients) live next to the real ones without seeing
-- each other. A trainer only sees the clients of his own space (see SpaceFilterConfig).
ALTER TABLE users ADD COLUMN IF NOT EXISTS sandbox BOOLEAN DEFAULT FALSE NOT NULL;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS sandbox BOOLEAN DEFAULT FALSE NOT NULL;
CREATE INDEX IF NOT EXISTS idx_clients_sandbox ON clients (sandbox);
