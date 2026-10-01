-- "¿Has olvidado tu contraseña?": single-use link (hash of the token) that expires in one hour.
-- Separate from the activation token, which marks accounts still to be activated.
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token_hash VARCHAR(64);
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_expires_at TIMESTAMP WITH TIME ZONE;
CREATE UNIQUE INDEX IF NOT EXISTS uk_users_reset_token ON users (reset_token_hash);
