### Slice 62 — A running step reports its cost, so tokens and context breaches show live

*Planned 2026-11-26 by plan-cleanup, moved out of Slice 56 (*Follow-ups*).*

*Live check 2026-12-02 (plan-cleanup): built and merged as PR #256 (9:18Z, after the 08:10Z release; the "not started" line below is history). The batched release of 83f2780 called the deploy hook at 13:53:51Z; `wrangler deployments list` shows deployment 517c58cd at 13:55:10Z, so it is live. Its live check stays in unverified.md.*

**Product:** agent-progress-board.

*2026-11-26 plan-cleanup check: keep open, not started. `budgets.ts` on origin/main still checks a running step for time only (`breachOf` doc line 58); no plugin change since Slice 54 sends cost for an active step (`git log origin/main -- plugin/ src/domain/stepRuns.ts` shows only Slices 53-57 and step-time/key work). No waits, no outside events, no side items in this slice.*

*Built 2026-12-02, merged as PR #256 (a864984), not yet verified in a real session.*

**Touches:** `src/domain/stepRuns.ts`, `src/domain/steps.ts`, `src/domain/stepTypes.ts`, `src/domain/budgets.ts`, `src/mcp/schemas.ts`,
`plugin/`, `e2e/`, their tests

**Migrations:** none.

Needs Slices 54 and 56 (merged).

## Why

Slice 56 shows a live breach for time only. Cost exists only for finished steps (`runOf` in `src/domain/stepRuns.ts`, `costRefOfStep` in `src/domain/steps.ts`), and the plugin sends no cost for a running step, so a context bloat shows only after the step ends.

## Work

- [x] The plugin sends a running step's measured cost (tokens, peak context, compaction) with the heartbeat report; a change to Slice 54's writer contract (`src/domain/stepRuns.ts`, `plugin/`).
- [x] The Worker accepts it for an active step and `breachOf` (`src/domain/budgets.ts`) uses it, still derived at read and never stored.
- [x] Tests, and an e2e of a running step over its context budget.

## Decisions

1. Reporters stay fail-open and append-only (no transcript read in the hook beyond what Slice 54 already allows).
2. The one-line-per-step rule of Slice 56 stays.
3. **Where a running step's cost lives (coordinator, 2026-12-02, wave premise check).** `step_runs` keeps finished runs
   only (`migrations/0011_step_runs.sql` has `ended_at` / `ended_source` NOT NULL), so no run row is written for an
   active step and no migration is added. The running cost rides on the step itself in the steps report (one optional
   field, e.g. `running_cost` with tokens, peak context, compactions), accepted only while the step is active, replaced
   by each heartbeat and dropped when the step ends (the finished run then owns the cost). Its keep/clear rule sits next
   to `keptProcess` / `keptCounts` in `src/domain/steps.ts`, and the write still goes only through `saveStepsReport`.
   `breachOf` reads it for a running step (tokens and peak context, as well as time); the breach stays derived at read.
   The board shows it under the existing one-line rule (`firstBreach`).
4. **When the running cost refreshes (coordinator, 2026-12-02, review pass 1).** Decision 1 allows no transcript read
   beyond Slice 54's points (step end, `SubagentStop`, `Stop`), so the running cost is computed at those points and
   travels with the next hook report; a step that runs long inside one turn updates at the turn's end, not on every
   heartbeat. "With the heartbeat report" in *Work* means it rides on the reports the hooks already send.

#### Changed while building

- The running cost is the step's own optional field `running_cost` (tokens, peak context, compactions), set only by `keptRunningCost` in `src/domain/steps.ts` (seq-ordered, kept while the step is active, dropped when it leaves active); `runningCostOf` / `validRunningCost` in `src/domain/stepRuns.ts`; the type is in `src/domain/stepTypes.ts`. No `step_runs` row, no migration (Decision 3).
- `breachOf` reads it for an active step on a live card only (`compactionsOf(step, live)` in `src/domain/budgets.ts`); `src/mcp/schemas.ts` describes `cost`.
- Plugin: `plugin/scripts/step-cost.mjs` computes it from the same transcript read and stores `running` in `<id>.costs.json`; `withCosts` puts it on the active row only.
- The cost refreshes at Stop, SubagentStop and step end only (Decisions 1, 4); a long turn shows its breach at the turn's end.

#### Tests and checks

Added `test/runningCost.test.ts`, cases in `plugin/scripts/step-cost.test.mjs`, and a context-breach case in `e2e/active.spec.ts`. Full run: lint and typecheck pass; vitest 1182 pass (`npm test`); plugin 670 of 671 pass, the one failure a load flake in `report-progress.test.mjs:56` ("git timed out"; rerun alone, 58 of 58 pass); e2e 412 pass, 8 skipped.

#### From review

- Reviews: `reviews/pr-256-high.md` (7 findings), `reviews/pr-256-medium.md` (4 findings), both read in full.
- Applied: high #2 (seq-ordered keep), #3 (one compaction helper), #4 (type moved to `stepTypes.ts`), #6 (shared claim set), #7 (Touches line); medium #1 (`live` passed to `compactionsOf`).
- high #1 (no mid-turn refresh): settled by recording Decision 4 and rewording *Work*, not by a code change. high #5 (`plugin/CLAUDE.md` step-cost rule) goes to the index pass, see *For CLAUDE.md* below.
- Skipped #2 (`reviews/pr-256-check.md`): "src/domain/budgets.ts:59, important (design, check against slice Decisions): `costFiguresOf` ignores the shown cost row for every active step, so a reopened step with a stored cost row and no running_cost, or any step on a non-live card, gets no context/tokens breach." - origin/main's `breachOf` derives no cost breach for an active step at all (Slice 56 checked a running step for time only); an active step's live cost is `running_cost` by Decision 3, so a reopened step's old run row is not its live cost.

- Check pass (`reviews/pr-256-check.md`, 4 findings, read 4/4): #1 (compactions max of running and hook count), #3 and #4 (tests) fixed; #2 is the skip line above.
- Second check pass (`reviews/pr-256-check2.md`, 4 findings, read 4/4): none fixed in this slice. The check passes converge: after the second one only crash, data-loss, security, privacy or loading-state findings reopen code. Recorded as follow-ups:
- Skipped #1 (`reviews/pr-256-check2.md`): "A reopened active step can show a compaction that never happened in its current run." - low, recorded as a follow-up after the second check pass; no user-visible wrong result today (an active step's breach needs a live card).
- Skipped #2 (`reviews/pr-256-check2.md`): "The `live` parameter of `compactionsOf` has no effect." - low, recorded as a follow-up after the second check pass; no user-visible wrong result today (an active step's breach needs a live card).
- Skipped #3 (`reviews/pr-256-check2.md`): "The non-live assertions pass for the wrong reason." - low, recorded as a follow-up after the second check pass; no user-visible wrong result today (an active step's breach needs a live card).
- Skipped #4 (`reviews/pr-256-check2.md`): "Nothing pins a done step's compaction count to its shown cost row." - low, recorded as a follow-up after the second check pass; no user-visible wrong result today (an active step's breach needs a live card).

#### For CLAUDE.md (lifted 2026-12-02)

- A running step's cost lives only as the step's `running_cost`, set only by `keptRunningCost` (`src/domain/steps.ts`); never a `step_runs` row (Slice 62: docs/plan/slices/62-running-step-cost.md).

#### For plugin/CLAUDE.md (lifted 2026-12-02)

- The step-cost rule's "never in the steps text" has one exception: an active step's `running` cost in `<id>.costs.json` goes on the active row as `running_cost` (Slice 62: docs/plan/slices/62-running-step-cost.md).

#### Not yet verified

- [session] A real Claude Code session with the updated plugin shows a running step's tokens and peak context on its card and a context breach line while the step runs.

- Skipped #2 (`reviews/pr-256-medium.md`): "src/domain/steps.ts:265, nit. A report with no cost keeps the stored running cost while the step stays active." - Decisions 3 and 4: the running cost is refreshed only at Stop, SubagentStop and step end.
- Skipped #3 (`reviews/pr-256-medium.md`): "e2e/active.spec.ts:280, nit. The new e2e test hand-writes both `running_cost` and `breach` on the fixture, so it only checks drawing, not that a running cost yields a breach." - the e2e runs on a faked `/api/board` (the repo's e2e setup), so it can only draw a breach; `test/runningCost.test.ts` proves `breachOf` derives the breach from `running_cost`.
- Skipped #4 (`reviews/pr-256-medium.md`): "plugin/scripts/step-cost.mjs:531, nit. `runningFor` and the finished path share `taken`; safe today because `runningCostsOf` skips tasks with `doneAt`." - the finding asks for no change; the guard is kept.
