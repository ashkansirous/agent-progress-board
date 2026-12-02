### Slice 72 — The optimiser's suggestions on the Consumption page, with their effect on the week

*In progress (wave 2026-12-02), draft PR.*

*Planned 2026-11-29 (Consumption request, goal 2). Needs Slices 70 and 71; uses Slice 69's applied marker.*

**Product:** agent-progress-board.

**Touches:** new `web/src/SuggestionsColumn.tsx`, `web/src/SuggestionDrawer.tsx`, `web/src/ForecastCard.tsx` (ticked
line and band), `web/src/ConsumptionPage.tsx`, `web/src/strings.ts`, `src/domain/forecast.ts` (`withSuggestions`),
`src/domain/suggestions.ts` (applied: predicted against measured, via `impactOf`), `src/api/consumptionDto.ts`,
`test/forecast.test.ts`, `test/suggestions.test.ts`, `e2e/consumption.spec.ts`, `src/application/consumption.ts`
(the applied join), `src/application/suggestions.ts`, `src/application/fixes.ts`, `e2e/consumptionFixture.ts`,
`web/src/consumptionApi.ts`, `web/src/useConsumption.ts`, `config/board.example.json` and `src/config.ts` (only if a
colour key is missing), `test/consumption*.test.ts`.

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

## Design

`Consumption.dc.html` lines 140-188 (Suggestions column, Details drawer with scrim), `ConsumptionDark.dc.html` (a
suggestion open), `ConsumptionPhone.dc.html` (phone drawer). Teal from `findBg` / `findBd` / `findFg`, applied from
`goodBg` / `goodBd`, all from config.

## Work items

1. `withSuggestions` and the applied measurement, with tests.
2. Suggestions column, tick boxes, the third forecast line, Details drawer (keyboard and focus), phone; E2E for
   ticking, time-only rows, an applied row and the drawer.

## Verification

- Unit: ticking two suggestions lowers the end by their points scaled to hours left; band includes their spread.
- E2E: a time-only row has no tick box; the drawer opens and closes with Escape.
- Live: the page lists the newest weekly report's suggestions.

## Not yet verified
