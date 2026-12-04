### Slice 60 — Process-key review follow-ups (from Slice 55)

*Built 2026-12-02 in the cloud (run cse_012UYzYSew4Sqw3CeYJxWW22), fixed locally, merged as PR #247 (43da843). Verified in a real session 2026-12-04 (live check).*

*Planned 2026-11-26 by plan-cleanup, moved out of Slice 55.*

**Product:** agent-progress-board.

*Checked 2026-11-26 (plan-cleanup-check), verdict keep open, nothing started:* all four items are this slice's own work and none waits on an outside event. Read on `origin/main`: no migration indexes `items.updated_at` (latest is `0012_findings.sql`; `STEP_LISTS_SINCE` in `d1Repository.ts` still orders by it); `recordUpdate` in `task-steps.mjs` never renames a known task from a changed subject; `storeKeyOnly` still returns false after storing; `keptCounts` in `steps.ts` turns a given `{}` into null (clears), only the doc comment says null clears.

**Touches:** `src/infrastructure/d1Repository.ts`, `migrations/`, `src/domain/steps.ts`, `plugin/scripts/hooks/task-steps.mjs`, `test/`, `plugin/scripts/hooks/*.test.mjs`, `plugin/scripts/hooks/hook-input.mjs` (`taskOf` keeps the former subject), `plugin/scripts/hooks/background-agents.mjs` (`taskMatchesLabel` tries it) (widened in review 1, 2026-12-02: the rename must not leave a duplicate row), `plugin/scripts/step-cost.mjs` (`withCosts` uses the one matcher; widened in the check pass, Decision 5)

**Migrations:** 0013

## Decisions (wave coordinator, 2026-12-02)

1. **A key-only change reaches the card:** when `storeKeyOnly` stores a process key that arrived without a status, the
   hook sends one report for that task row with its stored state unchanged and the new `process` key, through the same
   path as a status change (fail open). It never invents a status or a time.
2. **Only `null` clears counts** (Slice 55 Decision 6): `counts: {}` keeps the stored counts; `keptCounts` and its doc
   comment say the same, with a test for `{}` (kept), `null` (cleared) and absent (kept).
3. The index is `migrations/0013_items_updated_at.sql` (index only, no table rebuild), with a test that the
   `STEP_LISTS_SINCE` query plan uses it.

4. **Matching a reported step to a renamed task is two steps and pure** (`matchTaskIndex` in `background-agents.mjs`):
   (a) a task whose current subject matches the label by `sameLabel` wins; (b) only when no task's current subject
   matches, a former subject matches, and only when exactly one task holds that former subject (two holders: no match).
5. **One matcher, one rename guard (coordinator, after the check pass: third round in this area):** every place that
   ties a step label to a task (the overlay in `background-agents.mjs` and the cost and time join `withCosts` in
   `plugin/scripts/step-cost.mjs`) calls `matchTaskIndex`; no other label-to-task compare remains. Every subject change
   goes through `withName` in `task-steps.mjs`, which alone holds the guards: a key-only subject never renames, a
   `sameLabel`-equal subject is no rename, a nameless task is named, not renamed. `recordCreated` uses it too.

## Why

Four review findings of PR #209 were left out of Slice 55 as not its own work.

## Work

- [x] An index on `items.updated_at` for `STEP_LISTS_SINCE` (pr-209-medium #1); the read is capped at 1000 rows.
- [x] A TaskUpdate subject rename of a known task renames the step (pr-209-check-2-medium #3).
- [x] `storeKeyOnly` in `plugin/scripts/hooks/task-steps.mjs` stores a key change that arrives without a status but sends nothing to the board; decide and make the key reach the card (pr-209-check-3-medium #2).
- [x] `counts: {}` clears stored counts in `keptCounts` (`src/domain/steps.ts`); decide whether only `null` may clear (Slice 55 Decision 6) and test it (pr-209-check-3-medium #4).

#### From review

- Applied #3 (`reviews/pr-247-high.md`): a rename now keeps the task's former subjects (`taskOf`, last 5) and `taskMatchesLabel` tries them, so a reported step with the old label still matches and shows no duplicate row; case or space edits and key-only subjects never rename (test in `task-steps.test.mjs`).
- Applied (`reviews/pr-247-medium.md`) #2 (a repeated TaskCreated or a TaskCompleted with a new subject renames through `withName`, like a TaskUpdate), #3 (Decision 4) and #6 (tests for rename plus key change and the 5-name cap).
- Skipped #1 (`reviews/pr-247-medium.md`): "A TaskUpdate subject for a task with no stored name is dropped." - main already dropped it (`storeKeyOnly` returned false and `recordUpdate` ignored a nameless task before this branch), so it is not new here.
- Skipped #4 (`reviews/pr-247-medium.md`): "Non-partial index on `updated_at`, which moves on every upsert and heartbeat; archived and step-less rows are indexed too." - repeats pr-247-high #6, skipped under Decision 3 (a plain index).
- Skipped #5 (`reviews/pr-247-medium.md`): "`counts: {}` now keeps stored counts; a client that sent `{}` to reset keeps stale numbers." - repeats pr-247-high #4; the client text is outside Touches and is the recorded follow-up below.
- Applied (`reviews/pr-247-check-medium.md`) #1 and #2 (Decision 5): `withCosts` calls `matchTaskIndex`; `withName` holds the one rename guard and `recordCreated` uses it (tests in `step-cost.test.mjs` and `task-steps.test.mjs`).
- Skipped #3 (`reviews/pr-247-check-medium.md`): "Former-subject match has gaps." - Decision 4 settles that two holders of a former subject give no match.
- Skipped #4 (`reviews/pr-247-check-medium.md`): "`withName` ignores a case-only or whitespace-only rename." - pr-247-high #2 was applied on purpose: a case-only or space-only edit is no rename.
- Skipped #5 (`reviews/pr-247-check-medium.md`): "src/domain/steps.ts:96, nit (repeat). `counts: {}` now keeps stored counts but client text" - repeats pr-247-high #4: client text outside Touches, the recorded follow-up below.
- Skipped #6 (`reviews/pr-247-check-medium.md`): "Plain index on `updated_at` indexes archived and step-less rows the query discards, and costs a write on every heartbeat." - repeats pr-247-high #6, skipped under Decision 3.
- Applied (`reviews/pr-247-high.md`) #1, #2, #5 and #7 (key-only subject never renames, case or space edit is no rename, one doc block on `STEP_LISTS_SINCE`, plan assertion in `test/stepLists.test.ts`); high #4 and #6 are covered by the repeat lines above.
- Follow-up (#4): the client text still says only "left out or invalid keeps the stored ones, null clears them" (`src/mcp/schemas.ts`, `tools.ts`, `stepTypes.ts`), outside Touches; add "an empty object keeps them".
- Check pass 2 (`reviews/pr-247-check-2-medium.md`, read 5/5) converged; none of its findings is a crash, data loss, security, privacy or loading defect, so they go to the follow-ups below instead of another fix round:
  - #1 (important): `withCosts` in `plugin/scripts/step-cost.mjs` matches against all tasks and then checks the cost, where the old code filtered to costed tasks first; a reported "Build" can pair with an uncosted T1 though a renamed T2 holds the cost. May be the intended single-matcher outcome (it agrees with `overlayRoot`); decide, then pin with a test.
  - #2: the former-name fallback in `overlayRoot` (`background-agents.mjs`) depends on step order; claim all current-name matches first, then former names on the leftovers.
  - #3: `formerSubjects` (`hook-input.mjs`) has no length clip; clip to `STEP_LABEL_MAX` on store and read.
  - #4 (repeat of check-medium #4): a case-only or space-only rename is dropped, so the mirrored row keeps the old spelling; store the new text without a former name, or document and test.
  - #5 (repeat of high #6, check-medium #6): a partial index `WHERE archived_at IS NULL AND steps IS NOT NULL`, with the same predicate in the query; check the `BOARD_WHERE` and cron plans.

#### For CLAUDE.md (lifted 2026-12-02)

- Every step-label-to-task tie in the plugin hooks goes through `matchTaskIndex` (`plugin/scripts/hooks/background-agents.mjs`) and every task subject change through `withName` (`task-steps.mjs`); never a second compare (Slice 60: docs/plan/slices/60-process-key-follow-ups.md).

#### Not yet verified

- [session] A real TaskUpdate rename in a Claude Code session renames the card's step with no duplicate row, after the plugin update. **Passed (live check 2026-12-04):** a real TaskUpdate renamed the mirrored task from "A" to "B" at 00:07Z; the card kept one row, `mirror-task:1`, with the new label, its observed start and done times and a cost, and no second row.
