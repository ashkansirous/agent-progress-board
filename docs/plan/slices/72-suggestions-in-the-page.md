### Slice 72 — The optimiser's suggestions on the Consumption page, with their effect on the week

*Built 2026-12-02, merged as PR #255 (594215e), not yet verified on the live page.*

*Live check 2026-12-02 (plan-cleanup): the batched release of 83f2780 called the deploy hook at 13:53:51Z; `wrangler deployments list` shows deployment 517c58cd at 13:55:10Z, so this slice is live. Its live page check stays in unverified.md.*

*Planned 2026-11-29 (Consumption request, goal 2). Needs Slices 70 and 71; uses Slice 69's applied marker.*

**Product:** agent-progress-board.

**Touches:** new `web/src/SuggestionsColumn.tsx`, `web/src/SuggestionDrawer.tsx`, `web/src/ForecastCard.tsx` (ticked
line and band), `web/src/ConsumptionPage.tsx`, `web/src/strings.ts`, `src/domain/forecast.ts` (`withSuggestions`),
`src/domain/suggestions.ts` (applied: predicted against measured, via `impactOf`), `src/api/consumptionDto.ts`,
`test/forecast.test.ts`, `test/suggestions.test.ts`, `e2e/consumption.spec.ts`, `src/application/consumption.ts`
(the applied join), `src/application/suggestions.ts`, `src/application/fixes.ts`, `e2e/consumptionFixture.ts`,
`web/src/consumptionApi.ts`, `web/src/useConsumption.ts`, `config/board.example.json` and `src/config.ts` (only if a
colour key is missing), `test/consumption*.test.ts`, `src/domain/impact.ts` and the step-run read in
`src/infrastructure/d1Repository.ts` (durations for Decision 7; the applied-row reads for Decision 8),
`src/application/ports.ts` (if a read is added), `test/impact.test.ts`, a test holding `DETECTOR_KEYS` equal to the
plugin's detector ids.

**Migrations:** none.

## Why

The owner wants each suggestion in the page with what it would save and its predicted effect on the week's cap, and,
once applied, what it really saved.

## Decisions

- **Owner review done (owner, 2026-12-02):** the owner answered "yes" to building Slices 68-72 as planned (the open points listed to them: the Consumption tab and its mock, the "Fix for:" line and 7-day impact, the confidence labels, the 12-hour forecast wait and band, page-only ticks, and the `BOARD_CONFIG` colour change). The waves may build them.

1. **Rows:** detector name as kicker, how sure, title, "Saves about {N} tokens a week, {P} points of the cap (±{s})",
   basis "{runs} runs · {process} · mostly {thread name}", a "Show in the forecast" tick box and "Details".
2. **Time-only** ("Saves time only: about N min a week; no token saving to forecast") and null-points suggestions
   show with a dashed border and no tick box.
3. **Ticking is page state only** (not stored, the board stays read-only): the forecast's "With the ticked
   suggestions" line removes points x hours left / 168 per ticked suggestion; the band widens by their summed spread
   (`withSuggestions` in `forecast.ts`).
4. **Applied** (a finding marked applied by a `Fix for:` merge, Slice 69): "Applied {day} {HH:MM}", "Predicted:
   {name} drops about N%", "Measured since: down N% (H h of data, an early read)", measured by `impactOf`; never
   tickable.
5. **Details drawer:** title, saving box, proposed change, "How the estimate is made" (mock text), "Evidence · N runs"
   with each run's card key, step, time and result, footer "Approve it in your own repo; the board changes nothing."
6. Empty list: the column says no suggestions this week; source is the newest report card during the trial
   (Slice 70 Decision 5).
7. **The applied prediction's unit (coordinator, 2026-12-02, review pass 2; the mock trumps the plan).** The mock shows
   "Predicted: {name} drops about N%" on a time-only applied row too, so every applied row gets a prediction in the
   unit of its saving: tokens when it saves tokens, else cap points when it saves points, else time (seconds a week
   over the process's seconds a week before the merge, from the step runs' `started_at` to `ended_at`). One pure,
   unit-tested function picks the unit and computes it, and the "Measured since" line is read in the same unit, so the
   two lines always compare like with like. The percentage is not clamped (an over-estimate shows as it is). The rows'
   kind follows the same order: a points-only (big-model) row is not "time only" and keeps its tick box.
8. **Applied rows, one design (coordinator, 2026-12-02, check pass; the second round on this area, so the rule is fixed
   here).** An applied row comes from the `fixes` table (Slice 69's `Fix for:` record), not from whether a report or
   finding card is still fresh or open: every fix whose merge is inside `impactOf`'s measurement window gets a row, and
   its text (detector, title, saving) comes from the newest report card that carried that finding key, open, done or
   archived (archived items are kept 30 days, `ARCHIVE_KEEP_DAYS`). A fix whose finding is in no stored report shows no
   row. The window also bounds how many rows are measured per request. The prediction's denominator is the process's
   rate before the merge from one function in `src/domain/impact.ts` (`beforeRatesOf`, independent of "now", using the
   same token kinds and point conversion as the measurement); a cut read (`partial`) gives no prediction, with its own
   reason. Each "no prediction" case names its real reason (no saving, no fit, no earlier runs, cut read, not
   available).

## Design

`Consumption.dc.html` lines 140-188 (Suggestions column, Details drawer with scrim), `ConsumptionDark.dc.html` (a
suggestion open), `ConsumptionPhone.dc.html` (phone drawer). Teal from `findBg` / `findBd` / `findFg`, applied from
`goodBg` / `goodBd`, all from config.

## Work items

1. [x] `withSuggestions` and the applied measurement, with tests.
2. [x] Suggestions column, tick boxes, the third forecast line, Details drawer (keyboard and focus), phone; E2E for
   ticking, time-only rows, an applied row and the drawer.

## Verification

- Unit: ticking two suggestions lowers the end by their points scaled to hours left; band includes their spread.
- E2E: a time-only row has no tick box; the drawer opens and closes with Escape.
- Live: the page lists the newest weekly report's suggestions.

*Changed while building:* the Suggestions column is `web/src/SuggestionsColumn.tsx`; the Details drawer is `web/src/SuggestionDrawer.tsx` (reuses `useDialogFocus` and the board's overlay, panel and sheet). The forecast's ticked line and band come from `withSuggestions` (`src/domain/forecast.ts`) shown in `ForecastCard.tsx`. The DTO gained `applied`, `top_thread` and `report_week`. Applied rows follow Decisions 7 and 8 (`savingUnitOf`, `appliedOf`, `beforeRatesOf`, `pointsOfUse` in `src/domain/impact.ts`). The Slice 69 impact tile now prices through the same `costOf` path; its values are unchanged, because the base environment's multiplier is always 1 (`reviews/pr-255-check2.md`, answer 1). Ticks and the open drawer are page state only.

#### From review

*Findings read:* `reviews/pr-255-high.md` 8/8 (all fixed), `reviews/pr-255-medium.md` 7/7 (6 fixed, 1 skipped below), `reviews/pr-255-check.md` 8/8 (all fixed), `reviews/pr-255-check2.md` 2/2 plus two answers (recorded as follow-ups below).

- An applied row comes from the `fixes` table (Decision 8): every fix merged in the last `APPLIED_WINDOW_DAYS` (7, `IMPACT_BEFORE_DAYS`) days gets a row, its text from the newest report card that carried the finding, open, done or archived, up to `ARCHIVE_KEEP_DAYS` (30) back; applied rows are listed after the open ones (the mock's order). A finding in no stored report gives no row.
- The subtitle reads "from the optimiser · week of 23 Nov" as the mock does; the week comes from the source report's card key as data, the page builds the text.
- Every applied row predicts in the unit of its saving (Decision 7): tokens, else points of the cap, else time (seconds a week over the process's step seconds a week before the merge, from `started_at` to `ended_at`); the measured line uses the same unit, and the drop is not clamped. A points-only (big-model) row keeps its tick box and reads "Moves to {model}: saves about {points} points". Reasons without a prediction: the suggestion has no saving figure, the cap estimate is not ready (points), no earlier runs, the process's runs were read only in part (cut read), not available. The before rate is only `beforeRatesOf` and tokens are priced by one function (`pointsOfUse`, base multiplier included) for the prediction and the measurement. A row with no saving figure reads "No saving figure", never "0 min".
- Skipped #7 (`reviews/pr-255-medium.md`): "It takes the newest week across all projects' fresh reports while each project's rows come from its own newest report; the subtitle "week of 23 Nov" read from `suggestions[0]` can name a week that is not the source of the rows below it (also for applied rows kept from an older report)." - Decision 6 makes the newest report card the source during the trial, so the subtitle names that report's week.
- An open drawer and the ticks are dropped when their suggestion leaves a non-empty list (page state is pruned on each new list); an empty list (a failed suggestions read gives `[]`) is not pruned, so ticks come back with their keys.
- The tick boxes are hidden while the forecast has no pace line (builder choice: a tick that changes nothing would mislead).
- Evidence keys are grouped by `threadOf`, so "mostly {thread}" names the thread, not a helper card.
- Skipped #1 (`reviews/pr-255-check2.md`): "`appliedFromReports`), nit. It sorts and parses the `suggestions-json` block of every report card of the project" - low, recorded as a follow-up after the second check pass (fix: return early when no fix is applied, `if (applied.size === 0) return []`).
- Skipped #2 (`reviews/pr-255-check2.md`): "a finding card that carries its own suggestion block and closes" - low, recorded as a follow-up after the second check pass (a fix for a suggestion first seen on a finding card shows no row once that card closes; the limit is written in Decision 8; reading finding cards named by `fixes` would be needed if such rows are wanted).
- The second check also confirmed: the archived report-card read in `SUGGESTION_CARDS` is bounded by `ARCHIVE_KEEP_DAYS` (about 4 to 5 weekly cards per project), and the open list still uses only fresh, unarchived reports.

#### For CLAUDE.md (lifted 2026-12-02)

- Applied suggestion rows come only from the `fixes` table inside `APPLIED_WINDOW_DAYS` (`appliedInWindow`, `src/application/fixes.ts`); their text comes from the newest report card that carried the finding; the before rate is only `beforeRatesOf` and tokens become points only through `pointsOfUse` (`src/domain/impact.ts`) (Slice 72: docs/plan/slices/72-suggestions-in-the-page.md).
- A suggestion's prediction unit (tokens, else points, else time) is chosen only by `savingUnitOf`, and the "before" rate only by `beforeRatesOf` (`src/domain/impact.ts`); the measurement reads the same unit. Cap points in impact go only through `costOf` via `pointsOfUse`; never a second conversion (Slice 72: docs/plan/slices/72-suggestions-in-the-page.md).
- `SUGGESTION_CARDS` reads archived report cards (created within `ARCHIVE_KEEP_DAYS`) on purpose, like its archived finding keys: a named exception to the archive filter rule, kept to report cards (Slice 72: docs/plan/slices/72-suggestions-in-the-page.md).

## Tests

See PR #255 Test plan.

## Not yet verified

- [chrome] The live Consumption page lists the newest weekly report's suggestions, a tick moves the forecast's third line, and Details opens and closes.
- [chrome] An applied row shows "Applied ...", "Predicted ..." and "Measured since ..." once a `Fix for:` merge is recorded.
