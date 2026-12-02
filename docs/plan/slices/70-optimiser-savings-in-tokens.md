### Slice 70 — The optimiser estimates tokens saved per week and sends structured suggestions

*Built 2026-12-02, merged as PR #248 (210f503); not yet verified live (see Not yet verified).*

*Planned 2026-11-29 (Consumption request, goal 2 and its two gaps). Independent of Slice 68; Slice 72 needs it.*

**Product:** agent-progress-board.

**Migrations:** none

**Touches:** `src/application/ports.ts`, `src/infrastructure/d1Repository.ts` (`suggestionCards` read; widened in review 1, 2026-12-02), `src/application/consumption.ts` (return the list from `/api/consumption`), `plugin/scripts/fixtures/optimiser/config.json` (new thresholds), `plugin/scripts/optimiser/detectors.mjs`, `plugin/scripts/optimiser/optimise.mjs`,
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
10. **Source choice, one pure rule (coordinator, after the check pass: third round in this area):** `suggestionsOf`
    decides per project: (a) open finding cards (open, in_progress, blocked) that carry a block; else (b) the project's
    newest report card no older than 14 days (`REPORT_MAX_AGE_DAYS`, one constant); else nothing. A report suggestion
    whose `finding_key` names a card that is done or archived is dropped. The SQL read and the domain filter share the
    open statuses through one constant, held equal by a test. A failed suggestions read gives an empty list and a
    logged error, never a failed `/api/consumption` reply.

## Work items

1. Token estimates for context-bloat and big-model; weekly scaling; spread and how-sure, with detector tests.
2. Structured `suggestions` on the report card (schema, size limit within the existing item limits).
3. `suggestionsOf` and `pointsOfSuggestion` on the board, with tests; returned by `/api/consumption`.

## Verification

- Plugin tests: each detector's tokens and seconds per week on fixture runs.
- Board tests: a model without a weight gives null points; report and card sources give the same list.
- Live: the next weekly dry-run report card holds a `suggestions` list (read back with `get_item`).

## Built

Detectors give tokens and seconds per week, a spread and how sure; the suggestions ride as a `suggestions-json` block in the report card and finding card `details_md` (Decision 7). The board reads them with `suggestionsOf` and prices them with `pointsOfSuggestion` (both in `src/domain/suggestions.ts`); `/api/consumption` returns `suggestions` (optional in the DTO until the page slice shows it). New config keys: `bigModel.cheaperModel`, `savings.minRuns`, `savings.spreadShare`.

*Changed while building:* Decision 7 (block in `details_md`, not a new column) and Decision 10 (source rule per project, 14-day report age, closed or archived findings dropped) were added in the wave; the `suggestionCards` read was widened in review.

## Not yet verified

- [owner] The owner's optimiser config gets `bigModel.cheaperModel` set to the smaller model's exact name; until then big-model points show a dash.
- [session] The next weekly dry-run report card holds a `suggestions-json` block (read back with `get_item`) after the plugin update.

## Follow-ups

- From `reviews/pr-248-check-2-medium.md` finding 1 (rule break, documentation only, low): `SUGGESTION_CARDS` in `src/infrastructure/d1Repository.ts` is a named exception to the archive filter; the rule is lifted to `CLAUDE.md` in the index pass (block below), and `test/suggestions.test.ts` should keep a test pinning an archived finding dropping its report suggestion.
- From `reviews/pr-248-check-2-medium.md` finding 2 (low): fan-out's headline saving is redone runs x the median seconds of all rows, but its spread units are the actual seconds of the later runs, so the seconds spread mean can differ from `seconds_per_week` and the range may not surround the headline (`plugin/scripts/optimiser/detectors.mjs`, near lines 128 and 131). Fix: build the units from the same typical value, or note that the spread is of the actual later runs. Not fixed in this slice.

#### For CLAUDE.md (lifted 2026-12-02)

- Suggestions are chosen only by `suggestionsOf` in `src/domain/suggestions.ts` (per project: open finding cards with a block, else the newest report under `REPORT_MAX_AGE_DAYS`); points only by `pointsOfSuggestion`. The open finding statuses are one constant, `OPEN_FINDING_STATUSES`, shared with `SUGGESTION_CARDS`. `SUGGESTION_CARDS` reads archived finding cards on purpose (key and status only, never text) so their suggestions are dropped: the one named exception to the archive filter. The plugin's report key part and fence name are twins of the board's, held equal by `test/suggestions.test.ts` (Slice 70: docs/plan/slices/70-optimiser-savings-in-tokens.md).

#### From review

*Four findings files read in full: high (all fixed), medium (the rest fixed), check medium (the rest fixed), check 2 medium (two findings, both in Follow-ups; the check pass converged).*

- Skipped #2 (`reviews/pr-248-medium.md`): "Per project, one open finding card with a block hides the whole newest report; the report's other findings vanish." - Decision 8 says finding cards that carry the block win and the newest report card is read only when no open finding card carries one, applied per project; merging both sources would undo it.
- Skipped #6 (`reviews/pr-248-medium.md`): "Formatting slips: `ItemRepository,query` no space; `REPORT_KEY_MARK ="/optimiser-report-"` in suggestions.ts; import order in ports.ts." - formatting only, `npm run lint` passes, no behaviour change.
- Skipped #5 (`reviews/pr-248-check-medium.md`): "sourcesOfProject parses each finding card's block twice (carriesBlock, then suggestionsOf) on every Consumption request." - speculative cost with no measured slowness, the read is bounded; the Decision 10 rewrite also parses each open finding card once.
- Skipped #7 (`reviews/pr-248-check-medium.md`): "The spread's "sure" test can call a tiny-mean spread fairly sure, and percentile on 1-2 values gives equal low/high." - Decision 3 defines "how sure": "Fairly sure" with at least 8 runs and a spread under half the mean; the slice file wins.
- Skipped #7 (`reviews/pr-248-medium.md`): "Report key marker is written in two places (board and plugin REPORT_KEY_PART); the high pass said an equality test was added, but the fork saw no test tying them (verify test/suggestions.test.ts covers reportKey from report.mjs)." - fix pass 1 already added the twin equality test in `test/suggestions.test.ts` (finding 5 of `reviews/pr-248-high.md`).

## Notes moved from CLAUDE.md (2026-12-02)

- Suggestions are chosen only by `suggestionsOf` in `src/domain/suggestions.ts` (per project: open finding cards with a block, else the newest report under `REPORT_MAX_AGE_DAYS`); points only by `pointsOfSuggestion`. The open finding statuses are one constant, `OPEN_FINDING_STATUSES`, shared with `SUGGESTION_CARDS`. `SUGGESTION_CARDS` reads archived finding cards on purpose (key and status only, never text) so their suggestions are dropped: the one named exception to the archive filter. The plugin's report key part and fence name are twins of the board's, held equal by `test/suggestions.test.ts` (Slice 70: docs/plan/slices/70-optimiser-savings-in-tokens.md).
