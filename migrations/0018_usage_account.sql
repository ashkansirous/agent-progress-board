-- Slice 86: which Claude account a usage sample or cap reading came from. Rows reported before this carry 'default'.
-- Cap windows are worked out per (account, plan, window kind) when read (src/domain/cap.ts), so two accounts never mix.
ALTER TABLE usage_samples ADD COLUMN account TEXT NOT NULL DEFAULT 'default';
ALTER TABLE cap_readings ADD COLUMN account TEXT NOT NULL DEFAULT 'default';

-- SQLite cannot alter an index: the cap identity gets the account in front, so two accounts' readings of one moment both stay.
DROP INDEX IF EXISTS idx_cap_readings_identity;
CREATE UNIQUE INDEX idx_cap_readings_identity ON cap_readings (account, taken_at, plan, window_kind);

-- The sample identity too: two accounts' samples of one agent, model, environment and moment both stay.
DROP INDEX IF EXISTS idx_usage_samples_identity;
CREATE UNIQUE INDEX idx_usage_samples_identity
  ON usage_samples (account, agent_key, model, COALESCE(environment, ''), record_at);
