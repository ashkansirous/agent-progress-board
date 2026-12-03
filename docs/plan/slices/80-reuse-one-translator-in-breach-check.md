# Slice 80 — Reuse one translator in the step breach check

*In progress (wave 2026-12-03), draft PR.*

**Product:** Shared (agent-progress-board)

**Touches:** `web/src/stepsText.ts`, its stepsText test

**Migrations:** none.

## Why

Review follow-up of [Slice 63](63-budget-hardening.md) (`reviews/pr-237-check-medium.md` #1). `hasShownBreach` (`web/src/stepsText.ts`, near line 198) calls `translator()` for every step on every `findBreach` walk; `translator()` builds a new `Intl.PluralRules` each time (`web/src/strings.ts:598`). Read on origin/main 2026-12-03: still present.

## Work

- [ ] Reuse one translator (module-level, or one passed down from `firstBreach` through `findBreach`) instead of one per step; behaviour unchanged.
- [ ] Test the kind check directly: an unknown breach kind is skipped and a later real breach still shows.
