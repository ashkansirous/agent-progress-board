### Slice 70 — The optimiser estimates tokens saved per week and sends structured suggestions

*In progress (wave 2026-12-02), draft PR.*

*Planned 2026-11-29 (Consumption request, goal 2 and its two gaps). Independent of Slice 68; Slice 72 needs it.*

**Product:** agent-progress-board.

**Migrations:** none

**Touches:** `src/application/consumption.ts` (return the list from `/api/consumption`), `plugin/scripts/fixtures/optimiser/config.json` (new thresholds), `plugin/scripts/optimiser/detectors.mjs`, `plugin/scripts/optimiser/optimise.mjs`,
`plugin/scripts/optimiser/report.mjs`, the optimiser's tests under `plugin/`, `plugin/skills/process-optimiser/`
(text only), new `src/domain/suggestions.ts`, `src/application/suggestions.ts`, `src/mcp/schemas.ts` (the report's
`suggestions` field), `src/api/consumptionDto.ts`, `test/suggestions.test.ts`. Overlaps Slice 61 in
`detectors.mjs`: run them in different waves.

## Why

Most detectors leave `saving.tokens` empty (only approval, duplicate and low-yield fill it,
`plugin/scripts/optimiser/detectors.mjs`), savings are totals over the data rather than a weekly rate, a finding has
no "how sure" or spread, and during the 4-week trial (Slice 57, live 2026-11-26, about to 2026-12-24) no finding
cards exist, so the page would have nothing to show.

## Decisions

- **Owner review done (owner, 2026-12-02):** the owner answered "yes" to building Slices 68-72 as planned (the open points listed to them: the Consumption tab and its mock, the "Fix for:" line and 7-day impact, the confidence labels, the 12-hour forecast wait and band, page-only ticks, and the `BOARD_CONFIG` colour change). The waves may build them.

1. **Tokens per finding (decided 2026-11-29):** each detector gives tokens per run saved, from step cost rows:
   - duplicate, low-yield, approval: as today (the runs' own tokens).
   - context-bloat: cache-read tokens above the process's median per run.
   - big-model: no token saving; a points saving instead (same tokens priced at the smaller model's weight).
   - fan-out, serial, over-budget with only time: time only (`tokens` null); shown, never tickable.
2. **Per week:** saving per week = mean saving per run x runs per week over the data's span (scaled to 7 days).
3. **Spread and how sure:** spread is the range across runs (10th to 90th percentile); "how sure" is "Fairly sure"
   with at least 8 runs and a spread under half the mean, "Rough guess" otherwise. Rules live in the plugin as pure
   functions with thresholds from config, like the other detectors (Slice 57 rule).
4. **Cap points are derived at read on the board, never by the plugin:** the suggestion carries tokens per model
   and kind; the Worker turns them into points with `costOf` and the Slice 9 fit (spread converted the same way); a
   model with no weight gives null points (dash, not tickable). One function, `pointsOfSuggestion` in
   `src/domain/suggestions.ts`.
5. **How suggestions reach the page during the trial (approved 2026-11-29, answer 3):** the weekly report card
   carries the week's findings as a structured `suggestions` list (detector, process, title, runs, evidence up to 8,
   tokens by model and kind per week, seconds per week, spread, how sure, proposed change, finding key). The trial
   stays a dry run (no finding cards). The page reads the newest report card. When finding cards are turned on (the
   slice after the trial, Slice 57's *Watch* line), each card carries the same structured block and the page reads
   cards instead; one reader, `suggestionsOf`, handles both.
6. The board stays read-only: no tool approves or applies a suggestion.
7. **Where the list lives (wave coordinator, 2026-12-02):** a fenced block ```` ```suggestions-json ```` at the end of
   the report card's `details_md`, so no new column and no migration; it stays inside the existing `details_md` limit
   (`MAX_TEXT` in `src/mcp/schemas.ts`): when over, the lowest weekly savings are dropped and the block's `dropped`
   count says how many. `suggestionsOf` parses it; a block that does not parse gives an empty list, never an error.
8. **When both sources exist:** finding cards that carry the block win; the newest report card is read only when no
   open finding card carries one.
9. **Big-model points saving:** the suggestion carries the run's tokens by model and kind plus `cheaper_model`;
   `pointsOfSuggestion` gives the points at the current model minus the points at `cheaper_model` (null when either
   model has no weight). The plugin never computes points (Decision 4).

## Work items

1. Token estimates for context-bloat and big-model; weekly scaling; spread and how-sure, with detector tests.
2. Structured `suggestions` on the report card (schema, size limit within the existing item limits).
3. `suggestionsOf` and `pointsOfSuggestion` on the board, with tests; returned by `/api/consumption`.

## Verification

- Plugin tests: each detector's tokens and seconds per week on fixture runs.
- Board tests: a model without a weight gives null points; report and card sources give the same list.
- Live: the next weekly dry-run report card holds a `suggestions` list (read back with `get_item`).

## Not yet verified
