### Slice 68 — Consumption page: what each thread used, by range

*Built 2026-12-02 (wave 2026-12-02, merged as PR #242 (29f8261)); not yet checked on the live board.*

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
`e2e/consumption.spec.ts`, `e2e/consumptionFixture.ts`, `web/src/App.tsx` (render the new route),
`src/application/usage.ts` (exports only, so the page prices with the Usage page's own fit; widened by the coordinator),
`e2e/board.spec.ts` (the tab order line; widened by the coordinator).

**Secret order (coordinator, wave 2026-12-02):** the merge reaches the Worker only through the night's batched release, so
the live `BOARD_CONFIG` must work with both the old and the new code. Before writing the secret, the builder confirms from
`src/config.ts` that the deployed code ignores palette keys it does not know and that the new code tolerates the old
secret (a missing new key must not break config parsing for the rest of the page); if either is not so, make the new
keys optional at read and write that here. The secret is written from the secrets store only after both hold.

**Secret outcome (builder, 2026-12-02): not written.** Check 1 fails: the deployed `readPalettes` (`isPalette` in
`src/config.ts`) accepts only keys in its own `PALETTE_KEYS`, so a secret holding `otherC`, `goodBg`, `goodBd`, `findBg`,
`findBd` or `findFg` makes the old Worker log and drop the whole `palettes` block (every colour the secret sets) until the
release deploys. Check 2 holds: the new code lays the defaults (`config/board.example.json`) under the secret key by key
and `threadSeries` fills the line colours missing from an old three-colour `usage.series`, both tested in
`test/consumption.test.ts`. So the secret needs no write for the page to work; if the owner wants the new colours in the
secret, write it only after the release that carries this slice has deployed, then read the palette back from
`/api/consumption`.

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

## Follow-ups

- Chats are one thread per environment, not per session: `SessionWindow` has no key. Per session (Decision 5) needs a `key`
  on `SessionWindow` in `src/application/ports.ts` and `SESSION_WINDOWS` / `sessionWindowsFrom` in
  `src/infrastructure/d1Repository.ts`.
- The "session label the client sent" name source (Decision 2) does not exist yet: a thread is named by its card title, else
  its key.
- The live `BOARD_CONFIG` write waits for the release that carries this slice (the *Secret outcome* above, check 1).
- From the check pass (`reviews/pr-242-check.md`, all five sent here: check passes converge after the second pass and none is a crash, data-loss, security, privacy or loading finding):
  - Check #1: "`endLabelsOf` checks each label against earlier ones in placement order, not height order" (`web/src/ConsumptionChart.tsx:136`); fix: sort by y, place each at max(own y, previous + gap), clamp to the plot bottom.
  - Check #2: "Tooltip hit rectangles are centred on each point" (`web/src/ConsumptionChart.tsx:207`); the first and last hang half a bucket outside the plot; fix: clamp x and width to the plot edges.
  - Check #3: "On the phone `tickText` keeps only the weekday for the six-hour range" (`web/src/ConsumptionChart.tsx:62`); fix: keep the hour for `SixHours` on phone.
  - Check #4: "A chat's spans match on `environmentIdentity(w.environment)`" (`src/application/consumption.ts:96`) while the placed key comes from `environmentKey(..., base)`; an unlabelled chat can put all its points in the last bucket; fix: build spans through the same key function, with a test.
  - Check #5: "`compareRank` puts any thread with an unknown value above every fully known one" (`src/domain/threads.ts:107`); confirm against the spec or rank by known sum and mark unknown buckets.

#### From review

*Review files read: `reviews/pr-242-high.md` 6/6, `reviews/pr-242-medium.md` 7/7, `reviews/pr-242-check.md` 5/5.*

- High pass (`reviews/pr-242-high.md`): applied #2, #3, #4, #5.
- Skipped #1 (`reviews/pr-242-high.md`): "the header shows the new range with the old range's data for one render" - coordinator's triage: one render of the old data while the new range loads; no wrong value is kept or sent.
- Skipped #6 (`reviews/pr-242-high.md`): "the only rectangle is full plot width centred on the left edge" - coordinator's triage: the hover area with a single bucket is cosmetic and still opens the tooltip (the same class came back as check #2, now in Follow-ups).
- Medium pass (`reviews/pr-242-medium.md`): applied #1, #2, #3, #5, #6, #7.
- Skipped #4 (`reviews/pr-242-medium.md`): "End labels pushed down by END_LABEL_GAP with no lower bound." - end-label placement near the axis is cosmetic; no value is wrong.
- Check pass (`reviews/pr-242-check.md`): #1 to #5 not fixed here; each is listed under Follow-ups. The chats-per-session follow-up is also carried by [Slice 73](73-slice-59-check-pass-follow-ups.md).

## Not yet verified

- [chrome] The Consumption page on the live board after the batched release: tab order, the three ranges, both measures, the tooltip, and `/api/consumption?range=window` listing the real threads by name.
- [session] After the batch release deploys, write the new palette keys into the live `BOARD_CONFIG` secret (not written: the deployed code drops the whole `palettes` block on unknown keys), then read the palette back from `/api/consumption`.
- [chrome] Chat placement per session (a chat is one thread per environment today; see Follow-ups).

#### For CLAUDE.md (lifted 2026-12-02)

- A thread is only `threadOf` in `src/domain/threads.ts` and threads rank only by `compareRank` there; the page never re-ranks (Slice 68: docs/plan/slices/68-consumption-by-thread.md).
