-- Test space also for website requests and for the e-mails sent to them (no client yet): requests
-- made while testing stay in the test space. Existing rows are assigned once on start-up.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS sandbox BOOLEAN DEFAULT FALSE NOT NULL;
ALTER TABLE email_messages ADD COLUMN IF NOT EXISTS sandbox BOOLEAN DEFAULT FALSE NOT NULL;
