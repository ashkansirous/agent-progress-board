-- Slice 74: what a session or helper was, as the client sent it: a main session's custom title or the start of its first
-- prompt, a helper's description. Reported data, not derived; a thread's page name reads the newest non-null label.
ALTER TABLE usage_samples ADD COLUMN label TEXT;
