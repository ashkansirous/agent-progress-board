### Slice 63 — Budget hardening: four review follow-ups from Slice 56

*Planned 2026-11-26 by plan-cleanup, moved out of Slice 56.*

**Product:** agent-progress-board.

*Check 2026-11-26 (plan-cleanup-check): all four items read on origin/main (budgets.ts:9 plain index, ranMsOf skips stamped sources only for done steps, readBudgets logs only unknown process limits, breachText falls through to the context message). Verdict: keep open; nothing waits, nothing moved out.*

*Built 2026-12-02, merged as PR #237 (fcdf7b4). Checks at fix 2: 1014 vitest, 585 plugin, 352 e2e green; the final run-checks rerun was pending when this was written. Pure logic, no device check needed.*

*Check 2026-12-03 (plan-cleanup-check): items 1 to 4 built and merged (PR #237). The one *From review* follow-up (`hasShownBreach` builds a `translator()` per step, `web/src/stepsText.ts:198-199`, read on origin/main) is still present; it is a perf nit, not this slice's own work, so it moved to a proposed new slice. Verdict: close.*

**Touches:** `src/domain/budgets.ts`, `src/config.ts`, `web/src/stepsText.ts`, their tests (`test/budgets*.test.ts`, `test/config*.test.ts`, the `web/` stepsText test)

**Migrations:** none.

## Decisions (coordinator, 2026-12-02, from the premise check)

1. Item 2: board-stamped times never count toward a time budget, for a running or a finished step alike (the finished-step rule wins; it matches `betterTime`'s precedence: a stamp is the weakest source). A running step whose start is only stamped shows no time breach. One rule, in `breachOf` / `ranMsOf`.
2. Item 3: the known top-level keys under `budgets` are exactly those `readBudgets` reads today (the builder lists them from the code in a constant next to it); every other key is logged once by name, and the default stays in force.

Moved from Slice 56 (`reviews/pr-214-check-medium.md` #1 to #4). Needs Slice 56 (merged).

## Why

Four small defects found in review of PR #214, all still present on `origin/main` (read 2026-11-26).

## Work

- [x] **1.** `budgets.processes[step.process]` (`src/domain/budgets.ts:9`) reads inherited properties (a process named `constructor`); use `Object.hasOwn` or a null-prototype object. Test with `constructor` and `__proto__`. Built: `budgetOf` reads own keys only (`Object.hasOwn`), `readBudgets` builds a null-prototype map; tests in `test/budgets.test.ts`.
- [x] **2.** A running step is timed from a board-stamped `started_at` while a finished step skips stamped sources, so a late report can show "over budget" that vanishes when the step is done. Make the two agree (one rule in `breachOf`), with a test. Built: one `isStamped` rule in `src/domain/budgets.ts`; a stamped start is never timed, running or done (Decision 1).
- [x] **3.** Unknown keys under `budgets` in `src/config.ts` (`readBudgets`) are ignored silently (a misspelled `defaultPeak` leaves 150000 in force); log each unknown key by name. Built: `BUDGET_KEYS` next to `readBudgets`; unknown keys logged by name, default kept.
- [x] **4.** `breachText` in `web/src/stepsText.ts` sends every kind other than time or tokens to the context message; return null for an unknown kind. Built: `breachText` returns null for an unknown kind; `hasShownBreach` is `breachText(...) !== null`, so `firstBreach` skips unknown kinds and a later real breach shows.

*Changed while building:* review found that returning null left an empty span and hid a later real breach (`reviews/pr-237-high.md` #1), so `hasShownBreach` was added to `firstBreach`.

#### From review

- Applied: `pr-237-high.md` #1, #3, #4; `pr-237-medium.md` #2, #3, #4; `pr-237-check-medium.md` #2 (checkboxes).
- Moved 2026-12-03 (plan-cleanup-check) to a proposed new slice (`slice-63-new-1.md`): `pr-237-check-medium.md` #1: `hasShownBreach` in `web/src/stepsText.ts` builds a new `translator()` per step on every `findBreach` call (read at line 181); not yet changed. Test the kind directly or reuse one module-level translator.
- Skipped #2 (`reviews/pr-237-high.md`): "The stamped test is `=== TimeSource.Stamped` only." - a legacy row with no started_source predates sources; Decision 1 covers only stamped starts, so timing it stays as today.
- Skipped #5 (`reviews/pr-237-high.md`): "`BUDGET_KEYS` is a hand list next to `readBudgets`; a key added to `readBudgets` without updating it logs a false "unknown key"." - Decision 2 asks for a constant next to readBudgets; a test can hold it equal, not needed now.
- Skipped #6 (`reviews/pr-237-high.md`): "The unknown-key log interpolates the raw key with no cap or `JSON.stringify`, so a huge or control-character key floods or garbles the log on every config parse." - the key comes from the owner's own config file, not untrusted input; low.
- Skipped #1 (`reviews/pr-237-medium.md`): "A running step with a board-stamped start never shows a time breach." - exactly Decision 1: a stamped start is never timed.

#### Not yet verified

None: pure logic, covered by `test/budgets.test.ts` and the suites above; no device check.
