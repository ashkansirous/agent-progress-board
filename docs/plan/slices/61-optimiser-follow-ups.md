### Slice 61 — Optimiser detector and discovery follow-ups

*Planned 2026-11-26 by plan-cleanup, moved out of Slice 57.*

**Product:** agent-progress-board.

*Checked 2026-11-26 by plan-cleanup-check against origin/main (8e7c155 is the last optimiser commit): keep open. All 7 items are still unbuilt (maxGap Infinity at detectors.mjs:168, `compactions === 0` at :291, `new Date(parsed.now)` unchecked at optimise.mjs:38). No waits, no outside events.*

*In progress (wave 2026-12-02), draft PR.*

**Touches:** `plugin/scripts/optimiser/detectors.mjs`, `plugin/scripts/optimiser/optimise.mjs`, the optimiser's config thresholds file (if the thresholds live outside these two), `plugin/scripts/optimiser/*.test.mjs`

**Migrations:** none.

## Decisions (coordinator, 2026-12-02, from the premise check)

1. Serial detector: `maxGap` comes from the thresholds config with a default of 30 minutes (`maxGapMinutes: 30`); never Infinity. A run joins a chain only when it starts within `maxGap` of the previous run's end.
2. Duplicate detector: "a fix ran between" means a different process key finished a step on the same card between the two runs; such a repeat is not flagged. Only back-to-back repeats on one card count.
3. Context bloat: a row with no `compactions` field is unknown and skipped; the report prints one line `context-bloat: <n> runs skipped, compactions not recorded` when n > 0. `0` still means none.
4. `--now`: an unparsable value exits 2 with `invalid --now: <value>` before any read.
5. Discovery: findings for a project found by discovery close after a full read of that project, the same as a named project; the discovery notice marks partial only the projects whose read was actually partial.
6. Ranking: findings rank by estimated tokens wasted per week (descending), ties by seconds wasted; the report header states that rule in one line. No mixed-unit sum.

## Why

Slice 57's review passes left 7 follow-ups, skipped because the optimiser is report-only by default. They matter before
`--file-findings` becomes the default.

## Work

- [ ] Serial detector: `maxGap` defaults to Infinity and a repeated process joins a chain (pr-217-check-medium #4).
- [ ] Duplicate detector flags any repeat of the same process and label, even after a fix ran between (check-medium #5).
- [ ] Findings never close for a project found only by discovery (check-2-medium #1).
- [ ] In discovery mode the discovery notice marks every project partial (check-2 #2).
- [ ] Context-bloat detector: treat missing `compactions` as unknown and say so, or use `!row.cost.compactions` (check-2 #3).
- [ ] An invalid `--now` gives an Invalid Date; refuse it (check-2 #4).
- [ ] Ranking sums seconds and tokens/100000, two units; rank by a stated rule (check-2 #5, high #8).

Source: `docs/plan/slices/57-process-optimiser.md`, *From review*. The review files are `reviews/pr-217-*.md`.
