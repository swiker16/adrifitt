-- GDPR (RGPD) records:
-- * users.privacy_version / privacy_accepted_at: version of the privacy policy the client accepted in the app
--   and when (accountability, art. 5.2 and 7.1). A new version asks every client to accept it again.
-- * users.health_consent_at: explicit consent to process health data for the service (art. 9.2.a).
-- * users.deletion_requested_at: the client asked from the app to delete his data (art. 17); the trainer
--   gets a task with the one-month deadline.
-- * leads.privacy_version: version of the policy shown in the contact form when the request was sent.
-- Existing rows stay empty: clients accept the policy the next time they open the app.

ALTER TABLE users ADD COLUMN IF NOT EXISTS privacy_version VARCHAR(20);
ALTER TABLE users ADD COLUMN IF NOT EXISTS privacy_accepted_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS health_consent_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS privacy_version VARCHAR(20);

-- Retention job: requests are purged by date.
CREATE INDEX IF NOT EXISTS idx_leads_updated ON leads (updated_at);
CREATE INDEX IF NOT EXISTS idx_email_messages_created ON email_messages (created_at);
