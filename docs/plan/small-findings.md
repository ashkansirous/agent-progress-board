# Small review findings

Findings the reviews marked small, not fixed, one block per slice. A line is removed when it is fixed or planned.

### Slice 99: Token counts come from each session's own hooks, never from a scan of all session files

- plugin/scripts/usage-tick.mjs:205 a job's time stamp is written before the run starts and never undone, so a failed start loses that job for its whole gap (reviews/s99-high.md #2; reviews/s99-medium.md #1)
- plugin/scripts/usage-tick.mjs:632 `refreshEntry` saves without re-reading, so a concurrent run's newer offset, sent marks or `finished` flag can be overwritten (reviews/s99-high.md #3)
- plugin/scripts/usage-tick.mjs:614 an unterminated last line keeps moving `lastGrowAt`, so a session killed mid-line stays on the open list (reviews/s99-high.md #4)
- plugin/scripts/hooks/goal-reminder.mjs:197 no test shows that only PostToolUse reaches `requestTick`, or that a failing one leaves the reminder intact (reviews/s99-high.md #6)
- plugin/scripts/usage-tick.mjs:409 `registerFiles` does not reopen a `finished` entry, so a resumed session can be dropped at the next catch-up (reviews/s99-medium.md #2)
- plugin/scripts/hooks/goal-reminder.mjs:17 the static import of `usage-tick.mjs` means a load error there also stops the goal reminder (reviews/s99-medium.md #3)
- plugin/scripts/usage-tick.mjs:223 a call with no hook input plans no heartbeat, so a session with silent hooks is not kept fresh by a timer (reviews/s99-medium.md #4)
