### Slice 68 — Consumption page: what each thread used, by range

*In progress (wave 2026-12-02), draft PR.*

**Migrations:** none.

*Planned 2026-11-29 from the owner's Consumption request and the new canvas (docs/design/README.md, "The owner's
request for the Consumption page"). First of Slices 68 to 72; answers to the open questions approved 2026-11-29.*

**Product:** agent-progress-board.

**Touches:** `web/src/route.ts` (`Route`, `ROUTE_HASH`), `web/src/ViewTabs.tsx` (`TABS`), new `web/src/ConsumptionPage.tsx`,
`web/src/ConsumptionChart.tsx`, `web/src/ConsumptionTable.tsx`, `web/src/consumptionApi.ts`, `web/src/useConsumption.ts`,
`web/src/strings.ts`, `web/src/StatePanels.tsx` (Consumption states), new `src/domain/threads.ts`,
`src/domain/usage.ts` (`BucketUnit`, `bucketsBetween`: a 6-hour unit), `src/application/consumption.ts`,
`src/api/router.ts` (`GET /api/consumption` behind the Access check), `src/api/consumptionDto.ts`, `src/config.ts`
(`readSeries`, palette keys), `config/board.example.json`, `test/threads.test.ts`, `test/consumption.test.ts`,
`e2e/consumption.spec.ts`, `e2e/consumptionFixture.ts`, `web/src/App.tsx` (render the new route).

**Secret order (coordinator, wave 2026-12-02):** the merge reaches the Worker only through the night's batched release, so
the live `BOARD_CONFIG` must work with both the old and the new code. Before writing the secret, the builder confirms from
`src/config.ts` that the deployed code ignores palette keys it does not know and that the new code tolerates the old
secret (a missing new key must not break config parsing for the rest of the page); if either is not so, make the new
keys optional at read and write that here. The secret is written from the secrets store only after both hold.

## Why

Goal 1 of the owner: see how much each thread used in a chosen range. Today usage is split by slice, agent kind, model
and environment only; nothing is per thread (grounding 2026-11-28: `usage_samples.agent_key` holds
`<project>/session-<id>` or `<project>/session-<id>/agent-<id>`, `src/mcp/schemas.ts:156`, and no code folds helpers).

## Decisions

- **Owner review done (owner, 2026-12-02):** the owner answered "yes" to building Slices 68-72 as planned (the open points listed to them: the Consumption tab and its mock, the "Fix for:" line and 7-day impact, the confidence labels, the 12-hour forecast wait and band, page-only ticks, and the `BOARD_CONFIG` colour change). The waves may build them.

1. **A thread is one agent key with its helpers folded in:** `threadOf(agent_key)` strips a trailing `/agent-<id>`.
   One function, `threadOf` in `src/domain/threads.ts`; never a second copy.
2. **Its name comes from data:** the card title of the item whose key equals the thread key, else the session
   label the client sent, else the key. Never hard-coded. The environment shows under the name ("several" when the
   thread ran in more than one).
3. **Ranges:** `24h` (1-hour buckets), `window` (the current cap window, 6-hour buckets: a new `BucketUnit`
   `SixHours` in `bucketsBetween`, aligned to the window start), `30d` (daily, window starts from cap readings marked
   "Reset"). The Worker sends the buckets; the page draws them as sent (the Slice 35 rule).
4. **Measure:** "% of the cap" or "Tokens". Points per thread are `costByKey(deltas, fit, base, threadOf)` from
   `src/domain/capCost.ts`; a thread with a model that has no weight is null (dash), never 0 (Slice 9 rule). On
   `30d` the "Of the cap" column shows summed points ("N pts"), never a percent over 100; the tile reads "N cap points,
   summed over the K weekly windows it touches".
5. **Chats (approved 2026-11-29, answer 2):** a chat or Design session reports no tokens, so it appears as its own
   thread with the points `placeInWindows` gives it and a dash under Tokens, with a note "points estimated from when
   it was active". It is never left out. Its share by tokens is a dash; "Share of all usage" counts reported tokens
   only.
6. **Chart:** one line per thread for the top 5 by the chosen measure, the rest summed as "Everything else" (otherC).
   End labels on the top 4 (desktop only); a hover tooltip per bucket listing every thread, as the mock's `<title>`.
7. **Colours only from config:** `usage.series` grows to the canvas's five light/dark pairs; new palette keys
   `otherC`, `goodBg`, `goodBd`, `findBg`, `findBd`, `findFg` (light and dark, values in the Design section) in
   `config/board.example.json` and the real `BOARD_CONFIG` secret (the secret is updated by the builder through the
   secrets store, proven by reading `/api/consumption`'s palette back after deploy).
8. **Tab:** "Consumption" between "Active work" and "Usage" in the one `TABS` list, so every page (Board, Active
   work, Usage, Setup, desktop and phone) shows it; the old artboards don't draw it, the Consumption artboards do and
   win (newer mock).
9. Read-only: the page changes nothing.

## Design

Artboards (docs/design/): `Consumption.dc.html` (light, this week), `ConsumptionDark.dc.html` (24 h, tokens),
`ConsumptionMonth.dc.html` (30 days, resets), `ConsumptionPhone.dc.html` (phone, dark), `ConsumptionStates.dc.html`
(loading after 500 ms, "No usage in this range", failed load with Retry). Sections table in docs/design/README.md.

- Header: "Consumption", "Who used the cap, when, and what to change · {span} · updated HH:MM", range switch
  "24 h" / "This week" / "30 days".
- Tiles: "Used in this range", "Biggest user". (The impact tile is Slice 69.)
- "Consumption over time, by thread": unit line, measure switch "% of the cap" / "Tokens", legend, chart, reset
  markers ("Reset", muted).
- Table caption "Each thread in {this week|the last 24 hours|the last 30 days}"; columns Thread (swatch, name,
  environment), Tokens, Share of all usage (bar and %), Of the cap; last row "All threads".
- Colours to add: series light #2a78d6 #eb6834 #1baf7a #eda100 #e87ba4, dark #3987e5 #d95926 #199e70 #c98500
  #d55181; otherC #8A93A1 / #6B7383; goodBg #DDF3E9 / #123628; goodBd #A8DCC4 / #1E4A37; findBg #DDF3F0 / #123631;
  findBd #A9DDD5 / #1F5249; findFg #0B6B60 / #6FD8C9. Read each from the files, never from this list if they differ.
- Phone: no end labels, day-only ticks, 360 wide charts.
- The forecast, suggestions and Details blocks are Slices 71 and 72; this slice leaves their space out.

## Work items

1. `threadOf`, thread naming and per-thread token and point sums (domain and application), with tests.
2. The 6-hour bucket unit and its alignment test.
3. `GET /api/consumption?range=` behind the Access check, returning buckets, threads, totals, resets, palette.
4. Palette and series config, example file and live secret.
5. The page, chart, table, tab, states and phone layout; Playwright tests for the three ranges, both measures, the
   tooltip text and the loading state (shared clock helper).

## Verification

- Unit: helper rows fold into their thread; a model with no weight gives null points; a chat thread has points and
  no tokens; 6-hour buckets start at the window start.
- E2E: tab order Board, Active work, Consumption, Usage on every page; the table and chart match the fixture.
- After deploy: `/api/consumption?range=window` on the live board lists the owner's real threads by name.

## Not yet verified
