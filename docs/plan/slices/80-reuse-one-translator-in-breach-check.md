# Slice 80 — Reuse one translator in the step breach check

*Built and merged 2026-12-03 (PR #282). Fast tests only; no device run (web page code).*

**Product:** Shared (agent-progress-board)

**Touches:** `web/src/stepsText.ts`, its stepsText test

**Migrations:** none.

## Why

Review follow-up of [Slice 63](63-budget-hardening.md) (`reviews/pr-237-check-medium.md` #1). `hasShownBreach` (`web/src/stepsText.ts`, near line 198) calls `translator()` for every step on every `findBreach` walk; `translator()` builds a new `Intl.PluralRules` each time (`web/src/strings.ts:598`). Read on origin/main 2026-12-03: still present.

## Work

- [x] Reuse one translator (module-level, or one passed down from `firstBreach` through `findBreach`) instead of one per step; behaviour unchanged.
- [x] Test the kind check directly: an unknown breach kind is skipped and a later real breach still shows.

*Changed while building:* `firstBreach` (`web/src/stepsText.ts`) builds one translator and passes it through `findBreach` and `hasShownBreach`, so `translator()` runs once per call instead of once per step. One test added in `test/budgets.test.ts`: an unknown breach kind on a parent step, with a real breach on its child, still finds the child.

*From review:*
- review read: D:/agent-progress-board-worktrees/reviews/slice-80-high.md findings 3/3 "called from one place"
- review read: D:/agent-progress-board-worktrees/reviews/slice-80-medium.md findings 0/0 "No findings. Reviewed worktree"
- Skipped #1 (`reviews/slice-80-high.md`): "called from one place" - nit, no wrong behaviour; the wrapper stays as is (reconstructed).
- Skipped #2 (`reviews/slice-80-high.md`): "passes on the old code too" - nit; the test is kept as a behaviour-unchanged check, no spy on `translator` added (reconstructed).
- #3 (`reviews/slice-80-high.md`) applied: both Work checkboxes are now ticked.
