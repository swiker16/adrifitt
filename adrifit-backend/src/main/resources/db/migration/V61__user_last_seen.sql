-- Chat in real time: when each user was last connected to the app (the message stream, see
-- ChatStreamHub). Shown in the chat header as «Última vez hace X» while the other person is offline.
-- Written when a stream opens, every heartbeat while it stays open and when it closes.
-- Users from before this column have none (NULL): the chat just doesn't say when they were last seen.
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMP WITH TIME ZONE;
