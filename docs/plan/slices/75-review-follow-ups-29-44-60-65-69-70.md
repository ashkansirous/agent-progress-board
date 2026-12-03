### Slice 75 — Review follow-ups still open in Slices 29, 44, 60, 65, 69, 70 (low)

*Built 2026-12-03 (cloud worker `d53fb09` items 1-5, 7 and most of 6 and 8; local finish of items 6a and 8), merged as PR #268 (6ac9a95). Fast checks pass (lint, typecheck, `npm test`: vitest 1259, node 692; plugin hooks and step-cost tests 183). Item 4 not verified; one part of item 8 not built (see Decisions).*

*Plan cleanup check 2026-12-03: all own-work items done; item 4 (8a) is a repeat-under-load observation, moved to the plan.md Watch line (no failure reproduced, no cause named; `[session]` line stays in unverified.md). Verdict: close.*

**Product:** Shared (board and plugin)

**Touches:** `plugin/scripts/step-cost.mjs`, `plugin/scripts/hooks/background-agents.mjs`, `plugin/scripts/hooks/session-done.mjs`, `plugin/scripts/optimiser/detectors.mjs`, `src/mcp/schemas.ts`, `src/mcp/tools.ts`, `src/domain/stepTypes.ts`, `src/application/fixes.ts`, `src/application/ports.ts`, `src/application/board.ts`, `src/domain/impact.ts`, `src/domain/docSync.ts`, `web/src/SessionCards.tsx`, `web/src/cards.ts`, `plugin/hooks/hooks.json`, `plugin/scripts/step-cost.test.mjs`, `migrations/0016_*.sql`, and the tests beside each.

**Migrations:** 0016

Each item was re-read on origin/main on 2026-12-02 and is real and low (no crash, data loss, security, privacy or loading defect). Source lists stay in the named slice files.

- [x] 1. Slice 65 9a: `withCosts` (`plugin/scripts/step-cost.mjs`, ~518-550) and `overlayRoot` (`background-agents.mjs`) assign tasks separately; share one assignment or add a repeated-label test.
- [x] 2. Slice 65 9b: `taken` is filled as a side effect of `taskFor`; build the step-to-task map once or pin it with a test.
- [x] 3. Slice 65 6b: test that stored `step_runs` times change only when `seq` rises (no test pins it).
- [x] 4. (Moved 2026-12-03 to a Watch line in plan.md: a repeat-under-load check is an observation, not build work; nothing to build here.) Slice 65 8a: run `npm test` and `npm run test:e2e` under load a few times; name the cause of the one vitest case and two `active.spec` cases that failed once.
- [x] 5. Slice 60: client text (`src/mcp/schemas.ts`, `tools.ts`, `stepTypes.ts`) says "left out keeps the stored ones, null clears"; add "an empty object keeps them" for `counts`. Also its check-2 #1 (single matcher pairing with an uncosted task: decide and pin with a test), #4 (case-only rename keeps the old spelling) and #5 (partial index `WHERE archived_at IS NULL AND steps IS NOT NULL`; migrations end at 0015 and none exists).
- [x] 6. Slice 69: `markApplied` (`src/application/fixes.ts`) checks Done before archived; a reopened finding gets a second "Applied by" line; `impactOf` marks only `sinceHours < EARLY_READ_HOURS`, not a tiny `beforeHours` (`impact.ts`); `reportFix` validates `merged_at` before `fixByKey`, so a skewed retry is refused.
- [x] 7. Slice 70: fan-out spread units (`plugin/scripts/optimiser/detectors.mjs` ~128-131) use each later run's actual seconds while the headline uses the median; build both from one value.
- [x] 8. Slice 29 (all but the held goal, see Decisions): `RESUME_SLACK_MS` 3 s resume window, `currentAgents` deleting stop files inside a read helper (`session-done.mjs:105-109`), `writeJson` temp file left on kill, held goal with no SubagentStop.
- [x] 9. Slice 44: board-address links built twice (`addressLinks`, `stepUrls`) and hidden by `dedupeLinks` (`web/src/SessionCards.tsx:53-87`); build once.

*Changed while building:*

- Item 6, first clause: `markApplied` now checks archived before Done, through `findWithArchive` on `ItemRepository` (`src/application/ports.ts`, added to **Touches**); test in `test/fixes.test.ts`.
- Item 8: `currentAgents` is now a pure read; the stop-file deletion moved to `forgetResumedStops` in `session-done.mjs`. `RESUME_SLACK_MS` stays at 3 s, with a test for a record 3.5 s past the stop. The `writeJson` temp sweep already existed (`removeStaleTemps`), so nothing was added.
- `taskFor` (`plugin/scripts/step-cost.mjs`) matches over all free tasks, costed or not (the check-2 #1 decision from the earlier slice: an uncosted task of the step's name beats a costed task that holds the name only as a former one). When two tasks share a name it prefers the costed one: the free list is stable-sorted costed-first before `matchTaskIndex`. The new test had left its fake board open on failure, which made the plugin suite look hung.

*Decisions:* held goal with no SubagentStop is not built: no hook fires for it, so its card closes only by the board's 30-minute stale rule.

*From review:* PR #268 round first, the cloud worker's earlier rounds after it. Every PR #268 finding is a nit and none is a correctness, crash, data-loss, security, privacy or loading-state defect; the reasons below are reconstructed, written after the fact.

- review read: D:/agent-progress-board-worktrees/reviews/pr-268-high.md findings 8/8 "Fix: add the space and move the costed-first sort into a small helper"
- review read: D:/agent-progress-board-worktrees/reviews/pr-268-medium.md findings 1/1 "so a stop file written between reads makes the resume check use a different snapshot"
- Skipped #1 (`reviews/pr-268-high.md`): "the cost-not-yet-read ordering has no test" - reconstructed: the uncosted-beats-former-name outcome was decided and pinned in Slice 60; a missing test, no wrong output. Follow-up item F1.
- Skipped #2 (`reviews/pr-268-high.md`): "line 541 is over 200 characters" - reconstructed: style only. Follow-up item F2.
- Skipped #3 (`reviews/pr-268-high.md`): "A repeat `report_fix` of a stored key skips `mergedAtOf` and `targetsOf` validation" - reconstructed: the skewed-retry acceptance is the intended item 6 behaviour; the cost is one extra read and a retry with a bad body answered from the stored fix. Follow-up item F3.
- Skipped #4 (`reviews/pr-268-high.md`): "The doc comment on `STEP_LISTS_SINCE` still says it is served by `idx_items_updated_at`" - reconstructed: a comment in a file outside this slice's diff, no behaviour. Follow-up item F4.
- Skipped #5 (`reviews/pr-268-high.md`): "every items write keeps two `updated_at` indexes" - reconstructed: extra write cost only, no wrong output; dropping `idx_items_updated_at` needs a check of every read first. Follow-up item F5.
- Skipped #6 (`reviews/pr-268-high.md`): "`early_read` is now also true when the before window is under 24 hours" - reconstructed: a wording gap on the tile, already a known gap of item 6, not wrong data. Follow-up item F6.
- Skipped #7 (`reviews/pr-268-high.md`): "a reopened finding fixed by a different PR still gets a second" line - reconstructed: a cosmetic extra note line on the card, nothing lost. Follow-up item F7.
- Skipped #8 (`reviews/pr-268-high.md`): "live only in prose and are lost at the next plan cleanup" - reconstructed: the nits are listed as F1-F9 in this file; they are held by [Slice 77](77-open-nits-from-slice-75-review.md).
- Skipped #1 (`reviews/pr-268-medium.md`): "Narrow window (before this change the classification and delete shared one read)" - reconstructed: a narrow race that shows a stopped agent as running until the board's stale rule closes it; no data loss. Follow-up item F9.

*Follow-ups (open nits, now [Slice 77](77-open-nits-from-slice-75-review.md)):*

- F1. Pin with a test: a costed former-name holder against an uncosted task of the step's own name whose cost is not yet read (`plugin/scripts/step-cost.mjs:541`).
- F2. Format `plugin/scripts/step-cost.mjs:541-542` (space after `=`; move the costed-first sort into a helper).
- F3. `reportFix` (`src/application/fixes.ts:104-107`): validate `targetsOf` on a repeat, read the stored fix once.
- F4. Fix the `STEP_LISTS_SINCE` comment (`src/infrastructure/d1Repository.ts:882`): name `idx_items_steps_updated` and migration 0016.
- F5. Check whether `idx_items_updated_at` (0013) is still read; drop it or record why both stay.
- F6. `early_read` (`src/domain/impact.ts:214`): say in `web/src/ImpactTile.tsx` / `SuggestionsColumn.tsx` that the before window is short, or expose a separate flag.
- F7. "Applied by" note (`src/application/fixes.ts:85-86`): replace the first "Applied by" line when another PR fixes a reopened finding.
- F8. `detectors.mjs:132` fan-out median is unrounded.
- F9. `knownAgents` (`plugin/scripts/hooks/session-done.mjs:259-262`): read the stopped-agent files once and pass them on.

Earlier rounds:

- review read: D:/agent-progress-board-worktrees/reviews/s75-review-follow-ups-high.md findings 4/4 "stale doc comment names the wrong index"
- review read: D:/agent-progress-board-worktrees/reviews/s75-review-follow-ups-medium.md findings 4/4 "A repeat report_fix reads the stored fix twice"
- review read: D:/agent-progress-board-worktrees/reviews/s75-review-follow-ups-medium2.md findings 3/3 "Two finished tasks with the same name, one costed and one not". One important finding (#1, costed same-name task ignored when an uncosted one came first) fixed by the costed-first sort; two nits (#2 `taken` comment, #3 missing test orderings) fixed.
- High #1 (stale Not-yet-verified block) is fixed in this round. The other nits stay open for a later pass: `STEP_LISTS_SINCE` comment at `src/infrastructure/d1Repository.ts:882` names `idx_items_updated_at` but the query uses `idx_items_steps_updated`; the `fixes.ts` retry skips `targetsOf` validation; `detectors.mjs:132` fan-out median is unrounded; `fixes.ts` reads the stored fix twice on a repeat `report_fix`; the "Applied by" dedupe misses a reopened finding fixed by another PR; `early_read` stays true shortly after the board began collecting; the partial index helps only queries repeating its predicate.

## Review

- `D:/agent-progress-board-worktrees/reviews/s75-review-follow-ups-high.md`
- `D:/agent-progress-board-worktrees/reviews/s75-review-follow-ups-medium.md`
- `D:/agent-progress-board-worktrees/reviews/s75-review-follow-ups-medium2.md` (1 important finding, fixed; 2 nits, fixed)
- `D:/agent-progress-board-worktrees/reviews/pr-268-high.md` (8 nits, all skipped)
- `D:/agent-progress-board-worktrees/reviews/pr-268-medium.md` (1 low, skipped)

Each item gets a test where behaviour changes. Slice 65 6a (older step runs cut silently) and 6c (stealIfStale race) stay out: 6a needs the owner's page design, 6c needs a lock primitive.

#### Not yet verified

- [x] [session] Item 4 (run `npm test` and `npm run test:e2e` under load, a few times). Live check 2026-12-03 (final): passed. 3 rounds, each beside a second full `npm test`: `npm test` (vitest 1263, node 703) and `npm run test:e2e` (428 passed, 8 skipped) all green; the once-failing vitest and `active.spec` cases did not repeat, so no cause is named. Removed from unverified.md.
- Item 5 #1 and #4 were decided and pinned with tests (the single matcher outcome stays; a case-only rename keeps the old spelling).
- Items 1 and 2 are pinned with the repeated-label tests (`step-cost.test.mjs`) instead of a shared assignment.
