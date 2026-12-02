### Slice 71 — This week's cap and where it is heading

*Planned 2026-11-29 (Consumption request, forecast). Needs Slices 68 and 69; Slice 72 adds the ticked line.*

**Product:** agent-progress-board.

**Touches:** new `src/domain/forecast.ts`, `src/application/consumption.ts`, `src/api/consumptionDto.ts`, new
`web/src/ForecastCard.tsx`, `web/src/ConsumptionPage.tsx`, `web/src/strings.ts`, `test/forecast.test.ts`,
`e2e/consumption.spec.ts`, `e2e/consumptionFixture.ts`.

*In progress (wave 2026-12-02), draft PR.*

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

## Design

`Consumption.dc.html` lines 112-138: "This week's cap, and where it is heading", "Resets {day} {d Mon}, {HH:MM} ·
estimates, could be 10 to 20% off", the legend, the 0-110% chart with the dashed "Cap" line and "Now" line, end
labels (desktop only) and the sentence under it ("Used so far: N%. Before the fix to {name} this week was heading
for …"). `ConsumptionPhone.dc.html` for the phone layout; `ConsumptionStates.dc.html` for "Too early to forecast".

## Work items

1. `forecastOf` with tests (pace before and since, the 12-hour gate, cap-reached time, band).
2. The forecast card and its sentence, desktop and phone; E2E for the gate and both pace lines.

## Verification

- Unit: fixture windows with and without a fix; under 12 hours gives the not-ready state.
- Live: on the owner's board the forecast shows once the window is 12 hours old.

## Not yet verified
