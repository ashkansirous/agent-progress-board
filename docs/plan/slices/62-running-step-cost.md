### Slice 62 — A running step reports its cost, so tokens and context breaches show live

*Planned 2026-11-26 by plan-cleanup, moved out of Slice 56 (*Follow-ups*).*

**Product:** agent-progress-board.

*2026-11-26 plan-cleanup check: keep open, not started. `budgets.ts` on origin/main still checks a running step for time only (`breachOf` doc line 58); no plugin change since Slice 54 sends cost for an active step (`git log origin/main -- plugin/ src/domain/stepRuns.ts` shows only Slices 53-57 and step-time/key work). No waits, no outside events, no side items in this slice.*

*In progress (wave 2026-12-02), draft PR.*

**Touches:** `src/domain/stepRuns.ts`, `src/domain/steps.ts`, `src/domain/budgets.ts`, `src/mcp/schemas.ts`,
`src/application/board.ts`, `plugin/`, `web/src/` (step breach line only), `e2e/`, their tests

**Migrations:** none.

Needs Slices 54 and 56 (merged).

## Why

Slice 56 shows a live breach for time only. Cost exists only for finished steps (`runOf` in `src/domain/stepRuns.ts`, `costRefOfStep` in `src/domain/steps.ts`), and the plugin sends no cost for a running step, so a context bloat shows only after the step ends.

## Work

- [ ] The plugin sends a running step's measured cost (tokens, peak context, compaction) with the heartbeat report; a change to Slice 54's writer contract (`src/domain/stepRuns.ts`, `plugin/`).
- [ ] The Worker accepts it for an active step and `breachOf` (`src/domain/budgets.ts`) uses it, still derived at read and never stored.
- [ ] Tests, and an e2e of a running step over its context budget.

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
