-- Slice 69: a shipped fix, stored as reported by the shipping step: the PR's own merge time (GitHub's mergedAt, never the
-- report time), its link and title, and what it targets (JSON list of { finding_key } or { process }). Nothing derived is
-- stored: the impact and the "applied" state of a finding are worked out when read (src/domain/impact.ts).
-- No foreign key to items: a target is named by key, and a finding card may be archived and purged later.
CREATE TABLE fixes (
  key TEXT PRIMARY KEY,
  merged_at TEXT NOT NULL,
  link TEXT NOT NULL,
  title TEXT NOT NULL,
  targets TEXT NOT NULL,
  reported_at TEXT NOT NULL
);

CREATE INDEX idx_fixes_merged ON fixes (merged_at);

-- The impact read (Slice 69): the board's first step run (MIN(started_at)) and one process's runs in a time window.
CREATE INDEX idx_step_runs_started ON step_runs (started_at);
CREATE INDEX idx_step_runs_process_ended ON step_runs (process_key, ended_at);
