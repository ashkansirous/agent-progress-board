### Slice 65 — Task-row and step-cost review follow-ups (from Slices 53 and 54)

*Plan cleanup 2026-12-03 (6a re-check): still an owner design decision, `STEP_RUNS_FOR` still cuts at the newest 1000 (`git grep STEP_RUNS_FOR origin/main` -> d1Repository.ts:923; `user-says.mjs` found no owner words on it). Outstanding work line kept; slice stays closed.*

*Plan cleanup check 2026-12-03: own work done except 8a (moved to Slice 75 item 4, whose check is a [session] line in unverified). 6b, 9a, 9b were built by Slice 75 (PR #268, merged 2026-12-03); 6a and 6c moved out (6a: owner design line in plan.md Outstanding work; 6c: proposed numberless slice for the lock). Verdict: close.*

*Planned 2026-11-26 by the feedback loop of night 2026-11-25-1729 (note `docs/plan/notes/2026-11-25-1729-feedback-loop.md`):
the skipped review findings of Slices 53 and 54 were listed only in those built slice files, with no planned slice.*

**Product:** agent-progress-board.

*Plan cleanup check 2026-11-26: keep open. Items 1-6 and 8 are not built on origin/main (no Slice 65 commit; `keepMirroredRows` is still skipped for non-hook creation at `src/domain/upsert.ts:69-74`; the cost bound still reuses the `MAX_STEPS` text at `src/domain/steps.ts:139`). Item 7's stat-failure part is already built: `agentTime` in `plugin/scripts/hooks/background-agents.mjs` returns null (agent kept) on a failed stat, test 'Slice 49 2' covers it; the rest of item 7 is the Slice 49 nit lists, checked at build time. No outside waits.*

*Built (wave 2026-12-02), PR #253; items 1-5 and 7 done, items 6 and 8 partly (open parts in *Follow-ups*); merged as PR #253 (f90e469).*

**Touches:** `src/domain/steps.ts`, `src/domain/upsert.ts`, `src/domain/stepRuns.ts`, `src/application/board.ts`,
`src/infrastructure/d1Repository.ts`, `src/mcp/schemas.ts`, `src/mcp/tools.ts`, `src/application/processRuns.ts`,
`plugin/scripts/step-cost.mjs`, `plugin/scripts/hooks/background-agents.mjs`, `plugin/scripts/hooks/task-steps.mjs`,
`plugin/scripts/report-progress.mjs`, `plugin/scripts/sync-docs.mjs` and `plugin/scripts/hooks/hook-input.mjs` (the
`projectSlug` null callers, widened 2026-12-02 after review 2), `e2e/` (item 7's `waitForQuietScrolls`, item 8's `active.spec`), their tests (`test/`,
`plugin/scripts/**/*.test.mjs`)

**Decision (wave coordinator, 2026-12-02):** item 4 refuses a cost without `seq` (no stamping: a stamped seq could
overtake a later real one). Item 8 fixes only a cause it can name in the code (shared state or a wall-clock wait); a
test it cannot make fail is left with a line in this file, not guessed at.

**Decision (coordinator, 2026-12-02, after review 2):** projectSlug: one git call, 2 s; a timeout (and only a timeout) skips the report instead of guessing a slug; git missing (ENOENT) or not a repo gives the folder name, as before (review 3 finding 1).

Needs Slices 53 and 54 (merged). Each item names its findings file under `<repo>-worktrees/reviews/`; the full text of
each skip is in the Slice 53 and 54 files (*From review*).

## Work

From Slice 53 (`docs/plan/slices/53-task-tools-steps.md`, *From review*):

- [x] **1.** A whole-list report that drops a parent drops its mirrored task rows (`pr-205-check-2-medium.md` #3):
  re-attach unmatched task rows at top level or under the closest kept ancestor. Test: drop a parent, the task row stays.
- [x] **2.** A non-hook report that creates a new item skips `keepMirroredRows` (`pr-205-check-3-medium.md` #1): run it for
  non-hook creation in `src/domain/upsert.ts`. Test: a new item from a non-hook report keeps no task rows it did not own.
- [x] **3.** A report over 400 steps is refused with the "at most 200 steps" text (`pr-205-check-3-medium.md` #2): word the
  cost-bound refusal on its own.

From Slice 54 (`docs/plan/slices/54-step-cost.md`, *From review*):

- [x] **4.** A cost with no `seq` is stored with seq 0 and can never be corrected (`pr-207-check-2-medium.md` #1,
  `pr-207-check-3-medium.md` #2): refuse a cost without `seq`, or stamp one. Test both.
- [x] **5.** `cost_ref` can point at a row `runOf` did not store, or match another writer's row
  (`pr-207-check-2-medium.md` #3, `pr-207-check-3-medium.md` #1 and #3): set `cost_ref` only when the row was stored,
  keyed by writer. Test: a rejected cost leaves no `cost_ref`.
- [ ] **6.** (Partly done: the open parts are in *Follow-ups* below.) Smaller ones, one test each where it changes behaviour: stored row times change only when `seq` rises
  (check-2 #4); `stealIfStale` stat-then-rename race (check-2 #5); `readSync` short read in `step-cost.mjs` (check-2 #6);
  `withStepCosts` size and order before `fitItem` (check-2 #8, check #8); the newest-1000 step read cut (check #7);
  `tasks.find` takes the first label match (check #10); schema text says a cost needs an explicit `id` (check-3 #4);
  `cost` has no size bound in the schema (check-3 #5).

From Slice 49 (`docs/plan/slices/49-slice-48-follow-ups.md`, *Follow-ups (check pass 2)* and *(check pass 3)*):

- [x] **7.** A non-ENOENT stat failure (EBUSY, EACCES) drops an active agent older than 10 minutes from
  `readBackgroundAgents` (check pass 2 #2): keep it, with a test. The rest of that file's two follow-up lists
  (`waitForQuietScrolls` settled-page check, the unreachable `seen` backstop in `findChain`, the usageTools constant,
  the check-pass-3 nits) are done in the same pass, each checked against `origin/main` first.

- [ ] **8.** (Partly done: the open parts are in *Follow-ups* below.) (Feedback loop pass 2.) Under load the first full run of Slice 56's fix pass 2 failed
  `plugin` `report-progress.test.mjs` (projectSlug), one vitest case and two `active.spec` e2e cases, all green on
  rerun: find the shared state or wall-clock wait in each and fix it (Slice 38's clock helper for e2e).

## Verify

`npm run lint`, `npm run typecheck`, `npm test` green, with a test per item 1-5.

## Changed while building

- Touches was widened during the build to `plugin/scripts/sync-docs.mjs` and `plugin/scripts/hooks/hook-input.mjs` (the
  `projectSlug` null callers, after review 2).
- Items 1-5 were built in the cloud run `cse_012UYzYSup1miZ8kTHkcmBxD` (commit d35cb78); item 7 and most of items 6 and 8
  locally.
- Item 2 was already built (a non-hook report on a new item runs `keepMirroredRows`); a test now pins it.
- Item 6: `withStepCosts` size is built (`fitCostedItem` in `src/mcp/tools.ts`: costs go before events when a `get_item` reply is over the limit, the note says so); `tasks.find` first label match is built (one task serves one label-matched step in `withCosts`). Left open, by decision: the newest-1000 step-run read cut (`STEP_RUNS_FOR`) still drops older rows silently; a step whose row is older than an item's newest 1000 shows no cost. Making it visible needs a reply field and a page mark, which no review finding asked for; it is a design call for the owner.
- Item 7: done. Dropped the unreachable `seen` backstop in `findChain` (the SQL is tested), `waitForQuietScrolls` now rejects when `STAMP_START` is missing, the usageTools scheduled test also asserts rows stay. `modifiedAt` stays exported for its test (a nit, contract documented in the comment); the settled-page check is left to the callers' own waits (`openActive`, the Board heading), not changed.
- Item 8: one cause named and fixed: `projectSlug` runs `git` under a 2 s timeout; the test passes a longer one (`timeoutMs`), and production keeps the one 2 s call: a timeout gives no slug and the report is skipped (see *Decisions*). The one vitest case and the two `active.spec` cases did not repeat in isolation and name no shared state or wall-clock wait in the code: left as is, by the Decision.

## Not yet verified

- [x] [session] Item 8a: run the full suite (`npm test`, `npm run test:e2e`) under load a few times; the one vitest case and the two `active.spec` cases that failed once did not repeat in isolation and no cause is named. Live check 2026-12-03 (final): passed. 3 rounds, each beside a second full `npm test`: `npm test` (vitest 1263, node 703) and `npm run test:e2e` (428 passed, 8 skipped) all green; the once-failing cases did not repeat. Removed from unverified.md.
- [session] Item 5 and the `projectSlug` change in a real Claude Code session: a hook report files under the real project, and a forced git timeout skips the report instead of filing under the folder name.
- [session] Item 4: a real plugin copy's Stop hook sends `seq` on every cost, so no step loses its cost to the refusal.
- [moved 2026-12-03 to Outstanding work, no longer here] 6a: whether a step whose run is older than an item's newest 1000 should show a mark; needs a reply field and page design.

## Follow-ups (open parts of items 6 and 8, from the pr-253 high review)

- [ ] **6a.** (Moved out 2026-12-03 to an owner decision line in Outstanding work.) The newest-1000 step-run read cut (`STEP_RUNS_FOR`) still drops older rows silently; making it visible needs a reply field and a page mark (a design call for the owner).
- [x] **6b.** (Built in Slice 75 item 3: `test/stepRuns.test.ts:199`.) Stored row times change only when `seq` rises: the SQL already does it, but no test pins it.
- [ ] **6c.** (Moved out 2026-12-03 to a proposed numberless slice, stealIfStale lock.) The `stealIfStale` stat-then-rename race is narrowed, not closed (closing it needs a lock primitive).
- [x] **8a.** (Moved 2026-12-03 to a Watch line in plan.md, via Slice 75 item 4.) The one vitest case and the two `active.spec` e2e cases that failed under load: no cause named yet.

- [x] **9a.** (Built in Slice 75 item 1, repeated-label test.) (pr-253 check 2 #1) `plugin/scripts/step-cost.mjs:515`: `withCosts` filters tasks to finished rows, while `overlayRoot` in `background-agents.mjs` matches all open tasks, so with repeated labels (first step pending) times and cost can land on different steps. Fix: share one assignment, or add a repeated-label test.
- [x] **9b.** (Built in Slice 75 item 2, pinned by a test.) (pr-253 check 2 #2) `plugin/scripts/step-cost.mjs:516`: `taken` is filled as a side effect of `taskFor`, correct only while `costFor` calls it once per step. Fix: build the step-to-task map once, or pin it with a comment and test.

#### From review

Read: `pr-253-high.md` 9/9, `pr-253-medium.md` 6/6, `pr-253-check-medium.md` 4/4, `pr-253-check-2-medium.md` 2/2 (files in `D:/agent-progress-board-worktrees/reviews/`). High and medium: 1, 2, 4, 6-9 (high) and 1, 2 (medium) fixed. The two check files carry no Outcome section: check #1 (null only on a timeout) is fixed per the Decision above; check #3 got a depth-3 boundary test (the count was right, no code change); check #4 dedupes re-attached task rows by id, with a test.
- Skipped #2 (`reviews/pr-253-check-medium.md`): "projectResolver caches a null result for the whole run." The coordinator's projectSlug rule keeps a timed-out folder's null for that tick on purpose, so one tick waits at most 2 s per folder; the next tick asks git again.

- Skipped #1 (`reviews/pr-253-check-2-medium.md`): "`withCosts` filters tasks to finished rows" - second check pass: only crash, data-loss, security, privacy or loading-state findings reopen code; open as 9a.
- Skipped #2 (`reviews/pr-253-check-2-medium.md`): "`taken` is filled as a side effect of `taskFor`" - same rule, no failure path shown today; open as 9b.
- Skipped #3 (`reviews/pr-253-high.md`): "The `stealIfStale` race is narrowed, not closed: a hook can replace the lock between the second `statSync` and `renameSync`, so the rename moves the fresh lock." - the slice asked only to narrow the race; closing it needs a lock primitive and no failure path is shown (open as 6c).
- Skipped #3 (`reviews/pr-253-medium.md`): "plugin/scripts/report-progress.mjs:173, nit." - the slug cache is deleted (projectSlug is one 2 s git call, a timeout skips the report).
- Skipped #4 (`reviews/pr-253-medium.md`): "plugin/scripts/report-progress.mjs:181, nit." - the slug cache is deleted.
- Skipped #5 (`reviews/pr-253-medium.md`): "plugin/scripts/report-progress.mjs:207, nit." - the slug cache is deleted.
- Skipped #6 (`reviews/pr-253-medium.md`): "plugin/scripts/report-progress.test.mjs:47, nit." - the slug cache is deleted, so the test writes no cache files.
- Skipped #5 (`reviews/pr-253-high.md`): "A cost without `seq` is dropped silently (the refusal decision is right)." - only a cost file written before `seq` existed goes out without it and the next Stop rewrites it; the slice Decision chose refusal over stamping.

#### For CLAUDE.md (lifted 2026-12-02)

- `projectSlug` (`plugin/scripts/report-progress.mjs`) makes one git call with a 2 s limit; only a timeout returns null, and every caller then skips its report (fail open); never guess a slug from the folder after a timeout (Slice 65: docs/plan/slices/65-step-and-cost-follow-ups.md).
