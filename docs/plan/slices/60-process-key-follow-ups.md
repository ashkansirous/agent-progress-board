### Slice 60 — Process-key review follow-ups (from Slice 55)

*In progress (wave 2026-12-02), draft PR.*

*Planned 2026-11-26 by plan-cleanup, moved out of Slice 55.*

**Product:** agent-progress-board.

*Checked 2026-11-26 (plan-cleanup-check), verdict keep open, nothing started:* all four items are this slice's own work and none waits on an outside event. Read on `origin/main`: no migration indexes `items.updated_at` (latest is `0012_findings.sql`; `STEP_LISTS_SINCE` in `d1Repository.ts` still orders by it); `recordUpdate` in `task-steps.mjs` never renames a known task from a changed subject; `storeKeyOnly` still returns false after storing; `keptCounts` in `steps.ts` turns a given `{}` into null (clears), only the doc comment says null clears.

**Touches:** `src/infrastructure/d1Repository.ts`, `migrations/`, `src/domain/steps.ts`, `plugin/scripts/hooks/task-steps.mjs`, `test/`, `plugin/scripts/hooks/*.test.mjs`

**Migrations:** 0013

## Decisions (wave coordinator, 2026-12-02)

1. **A key-only change reaches the card:** when `storeKeyOnly` stores a process key that arrived without a status, the
   hook sends one report for that task row with its stored state unchanged and the new `process` key, through the same
   path as a status change (fail open). It never invents a status or a time.
2. **Only `null` clears counts** (Slice 55 Decision 6): `counts: {}` keeps the stored counts; `keptCounts` and its doc
   comment say the same, with a test for `{}` (kept), `null` (cleared) and absent (kept).
3. The index is `migrations/0013_items_updated_at.sql` (index only, no table rebuild), with a test that the
   `STEP_LISTS_SINCE` query plan uses it.

## Why

Four review findings of PR #209 were left out of Slice 55 as not its own work.

## Work

- [x] An index on `items.updated_at` for `STEP_LISTS_SINCE` (pr-209-medium #1); the read is capped at 1000 rows.
- [x] A TaskUpdate subject rename of a known task renames the step (pr-209-check-2-medium #3).
- [x] `storeKeyOnly` in `plugin/scripts/hooks/task-steps.mjs` stores a key change that arrives without a status but sends nothing to the board; decide and make the key reach the card (pr-209-check-3-medium #2).
- [x] `counts: {}` clears stored counts in `keptCounts` (`src/domain/steps.ts`); decide whether only `null` may clear (Slice 55 Decision 6) and test it (pr-209-check-3-medium #4).
