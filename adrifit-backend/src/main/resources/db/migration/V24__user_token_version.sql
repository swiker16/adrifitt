-- Sessions (JWT) carry the user's token version; a new password (change, reset, activation, new
-- temporary password) increments it and every session opened before stops working.
-- Existing users start at 0, the same value the filter assumes for tokens issued before this
-- version (without the claim), so nobody is signed out by the update itself.
ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;
