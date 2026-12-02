### Slice 71 — This week's cap and where it is heading

*Planned 2026-11-29 (Consumption request, forecast). Needs Slices 68 and 69; Slice 72 adds the ticked line.*

**Product:** agent-progress-board.

**Touches:** new `src/domain/forecast.ts`, `src/application/consumption.ts`, `src/api/consumptionDto.ts`, new
`web/src/ForecastCard.tsx`, `web/src/ConsumptionPage.tsx`, `web/src/strings.ts`, `test/forecast.test.ts`,
`e2e/consumption.spec.ts`, `e2e/consumptionFixture.ts`.

*Built (wave 2026-12-02), merged as PR #252 (b9edbca).*

## Why

The owner wants to know whether the week's cap will run out, and how the latest fix changed that. Nothing computes a
pace or forecast today (grounding 2026-11-28).

## Decisions

- **Owner review done (owner, 2026-12-02):** the owner answered "yes" to building Slices 68-72 as planned (the open points listed to them: the Consumption tab and its mock, the "Fix for:" line and 7-day impact, the confidence labels, the 12-hour forecast wait and band, page-only ticks, and the `BOARD_CONFIG` colour change). The waves may build them.

1. **Lines:** "Used so far" (cap readings of the current window), "Pace before the fix" (points per hour from the
   window start to the latest fix in it), "Pace since the fix" (since that fix), each projected from now to the reset.
   With no fix in the window there is one pace line, "At this pace". One rule, `forecastOf` in
   `src/domain/forecast.ts`; nothing stored.
2. **Shown only after 12 hours of reports in the window;** before that the "Too early to forecast" state
   (`ConsumptionStates.dc.html`). The 12 is one constant in `forecast.ts`.
3. **Band:** about 15% of the remaining growth either side (mock's note); Slice 72 adds the ticked suggestions'
   spread.
4. "Cap reached {day} {HH:00}" when a line crosses 100; otherwise "N% at this pace".
5. **The forecast ignores the range:** it is always the current week, and the card shows on every range, also under the
   empty card when the range has no thread use (review of PR 252, finding 4).
6. **Unknown reset:** a window with no reset time is taken to end 168 h after its start (`windowResetMs`, the one place);
   when that moment, or a known reset, is not after `now`, the forecast is null (no card), never a past "Resets" date.
7. **How `now` is used:** the clock's `now` decides whether the window is still live (rule 6) and is the window's age in
   the "Too early to forecast" text ("The week started n hours ago", not the span of the readings). "Used so far" and the
   projections start at the last reading; the card says nothing about an old reading (the mock has no copy for it). At or
   over 100% at the last reading the sentence reads "Cap reached {time}." (past tense).

8. **At the cap (review of PR 252, second round):** when a reading in the window is at or over 100%, `forecastOf` sets
   `cap_reached_at` to the first such reading's time (never the last reading's) and projects nothing: `pace`, `band`,
   `before` and `fix` are null. The card shows only "Used so far" and the sentence "Used so far: N%. Cap reached
   {time}."; no pace line, band, end label or pace legend. The page only renders what `forecastOf` returns. The
   readings are sorted by parsed time inside `forecastOf`; no rule relies on the input's order.

## Design

`Consumption.dc.html` lines 112-138: "This week's cap, and where it is heading", "Resets {day} {d Mon}, {HH:MM} ·
estimates, could be 10 to 20% off", the legend, the 0-110% chart with the dashed "Cap" line and "Now" line, end
labels (desktop only) and the sentence under it ("Used so far: N%. Before the fix to {name} this week was heading
for …"). `ConsumptionPhone.dc.html` for the phone layout; `ConsumptionStates.dc.html` for "Too early to forecast".

## Work items

1. [x] `forecastOf` with tests (pace before and since, the 12-hour gate, cap-reached time, band).
2. [x] The forecast card and its sentence, desktop and phone; E2E for the gate and both pace lines.

## Verification

- Unit: fixture windows with and without a fix; under 12 hours gives the not-ready state.
- Live: on the owner's board the forecast shows once the window is 12 hours old.

## Not yet verified

- [chrome] On the owner's board the forecast shows once the window is 12 hours old.
- [chrome] On the live board the forecast card shows once the week's window is 12 hours old, and the at-cap card after a cap.

#### Changed while building

- `forecastOf` (`src/domain/forecast.ts`): 12-hour gate (`FORECAST_MIN_HOURS`), band 15% clamped to 100, the at-cap rule runs before the gate, `roundPercent` is the one rounding rule, `windowResetMs` the one unknown-reset rule. `readForecast` (`src/application/consumption.ts`) reads the current week whatever the range; the `forecast` field is in `src/api/consumptionDto.ts`; the card is `web/src/ForecastCard.tsx` (desktop, phone, "Too early" state, at-cap card); strings in `web/src/strings.ts`; e2e in `e2e/consumption.spec.ts` with `demoForecast` in `e2e/consumptionFixture.ts`.
- Builder's choice: a fix under 1 hour old is ignored (one "At this pace" line).
- Builder's choice: the "Pace before the fix" line is left out when the fix came in the window's first hour.
- Builder's choice: the card sits full width under the threads card until Slice 72 adds the Suggestions column.

#### From review

Files: `reviews/pr-252-high.md` (10 findings), `reviews/pr-252-medium.md` (4 findings, #4 not listed in its outcome), `reviews/pr-252-check-medium.md` (5), `reviews/pr-252-check-2-medium.md` (5).

- `pr-252-high.md`: findings 1-10 fixed (hours text uses the window's age; unknown-reset past window gives null; `now` used; card shown on an empty range; shared fix read; end-label keys; `CAP_PERCENT` import; past-tense cap; day ticks inside the plot; test title and `threads: []` case).
- `pr-252-medium.md`: findings 1, 2, 3 and 5 fixed (first cap-reading time, no projection at cap, no spread of readings, Date.parse compare). Finding 4 (missing space between attributes in `ForecastCard.tsx`) has no outcome line in the file.
- Applied: `reviews/pr-252-check-medium.md` #2 #3 #4 (gate after the cap test, band nulled at cap, `roundPercent` cap crossing); #5 after a re-check; #1 is left out, below.
- `pr-252-check-2-medium.md`: findings 1-5 are follow-ups, not built (second check pass: only crash, data-loss, security, privacy or loading-state findings reopen code):
  - #1 `src/domain/forecast.ts:152`, important: "A fix merged under an hour before the last reading is dropped entirely: `fixOf` returns null when `sinceHours < MIN_PACE_HOURS`, losing the before pace too." This is the builder's choice above (a fix under 1 hour old is ignored); the "Pace before the fix" clause then pops in an hour later.
  - #2 `src/domain/forecast.ts:189`, nit: "The no-fix pace averages from window start (or the synthetic 0 anchor) to the last reading, not a recent span." A week idle until day 5 then burning hard shows a diluted pace.
  - #3 `web/src/ForecastCard.tsx:187`, nit: "`ForecastChart` is about 35 lines, over the 3-30 line rule."
  - #4 `src/application/consumption.ts:1`, nit: "Import line has `type ConsumptionResponse,type ConsumptionSeriesDto` (no space) and is very long."
  - #5 `web/src/ForecastCard.tsx:71`, nit: "`const rounded = roundPercent;` is a pointless alias."
- Skipped #1 (`reviews/pr-252-check-medium.md`): "Forecast anchors on the last reading and never compares it with now." - Decision 7 (settled after review 1): user-visible times start at the last reading and the card says nothing about an old reading, because the mock has no copy for it.
- Applied: `reviews/pr-252-check-medium.md` #5 after the coordinator found its skip reason wrong (usage.ts:297)
- `pr-252-check-3-medium.md` (third check pass, after the #5 fix): no finding that may change code; follow-ups, not built:
  - #1 `src/domain/forecast.ts:12`, nit: "WINDOW_HOURS=168 duplicates MS_PER_WEEK in capCost.ts."
  - #2 `src/application/consumption.ts:1`, nit: the same import spacing as check-2 #4.
  - #3 `web/src/ForecastCard.tsx:200`, nit: "the card reads started 0 hours ago in the first hour."

#### For CLAUDE.md (lifted 2026-12-02)

- The week forecast is derived at read only by `forecastOf` (`src/domain/forecast.ts`), one rounding rule `roundPercent`, one unknown-reset rule `windowResetMs`; the page renders what it returns and never computes a pace (Slice 71: docs/plan/slices/71-week-forecast.md).
