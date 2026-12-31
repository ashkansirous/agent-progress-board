### Slice 93 — One Usage page: accounts, who used it, what to change, rates

*Planned.*

**Untried:** none

**Touches:** `web/src/ViewTabs.tsx`, `web/src/route.ts`, `web/src/App.tsx`, `web/src/UsagePage.tsx`, `web/src/ConsumptionPage.tsx`, `web/src/usage.css`, `web/src/strings.ts`, `web/src/CapTiles.tsx`, `web/src/CapLine.tsx`, `web/src/ForecastCard.tsx`, `web/src/UsageControls.tsx`, `web/src/ConsumptionChart.tsx`, `web/src/ConsumptionTable.tsx`, `web/src/SuggestionsColumn.tsx`, `web/src/CapCostSection.tsx`, `web/src/TokenKindsTable.tsx`, `web/src/SourcesSection.tsx`, `web/src/usageApi.ts`, `web/src/consumptionApi.ts`, `web/src/theme.ts`, `src/domain/cap.ts`, `src/domain/usage.ts`, `src/domain/threads.ts`, `src/domain/forecast.ts`, `src/application/usage.ts`, `src/application/consumption.ts`, `src/api/usageDto.ts`, `src/api/consumptionDto.ts`, `src/config.ts`, `config/board.example.json`, `plugin/scripts/usage-report.mjs`, `test/cap.test.ts`, `test/usage.test.ts`, `test/consumption.test.ts`, `test/threads.test.ts`, `test/forecast.test.ts`, `e2e/usage.spec.ts`, `e2e/usageFixture.ts`, `e2e/consumption.spec.ts`, `e2e/consumptionFixture.ts`, `CLAUDE.md`

**Why.** The owner changed the design canvas (2026-12-23, request copied in `docs/design/README.md`): the Consumption page and the old Usage page become one Usage page that answers four questions in order (Accounts, Who used it, What to change, and what 1% of the week costs), and every cap figure is per account. The mock is `docs/design/Usage.dc.html` and `docs/design/UsagePhone.dc.html`; `canvas.json` `notes.usageNote` explains it and `notes.dark` holds the new colour values.

Read 2026-12-23 from `origin/main` (`05d4886`):

- Tabs today are Board, Active, Consumption, Usage (`web/src/ViewTabs.tsx`).
- Consumption (`ConsumptionPage.tsx`) shows: a header with range and account, totals tiles (Used, Biggest, Impact), the chart with its table, the forecast, the suggestions and their drawer.
- Usage (`UsagePage.tsx`) shows: cap tiles (per account when there are several), the cap line, the token chart with the per-token-kind table, cap cost (hidden when several accounts are side by side), sources and "when", task cost and agent-kind cost.
- The cross-account sum is `roomLeft()` in `src/application/usage.ts`, shown by `AccountCaps` in `web/src/CapTiles.tsx`.
- Ranges are `24h`, `window` (since the current weekly window started) and `30d` (`src/domain/usage.ts`).
- Splits that exist on the server: thread (Consumption, top 5 plus "Everything else"), model, token kind, agent kind, environment (`buildSplits` in `src/application/usage.ts`). Project has none; it can be derived from task keys.
- A thread's name is the newest task card's title, else the item's title, else the client label, and the client label is the custom title or the start of the first prompt (`threadNameOf`, `plugin/scripts/usage-report.mjs`). No outcome is used.
- The forecast is priced for one account (`src/application/consumption.ts`). No reading-age warning exists; tiles show only "reading taken HH:MM".
- Suggestions with no saving sit in the same list, dashed (`SuggestionsColumn.tsx`). There is no folded list.

Changed by [Slice 99](99-usage-from-own-session.md) (merged 2026-12-31): a session now reports only itself and its own helpers, a main session at most once an hour and at SessionEnd, so token figures by account or thread may be an hour late; history that both accounts sent before it stays counted twice (Slice 99 Decision 4).

**Check first: account b's dropped readings (read live 2026-12-23, read-only SELECTs on the board's database).** It was a real reset that the rule misread.

- Account b's weekly reading rose steadily to 92% (18 readings at 92% up to 2026-12-21 22:23 UTC). The next reading, 22:29 UTC, was 0%, and from there it rose again, one point at a time, to 33% by 2026-12-23 22:52 UTC (337 readings by then; the page showed 287 when the owner looked).
- Every one of those readings carries the same weekly reset time as the 92% reading (2026-12-25 15:00 UTC), and that time had not passed. The short window's reset time changed in the same five minutes (02:10 to 03:20 UTC).
- So the weekly use was set back to zero in the middle of its window and the reset time stayed. `isReset` in `src/domain/cap.ts` reads two readings with the same reset time as the same window, so every later reading is under the old peak and is dropped. The page has shown 92% for two days while the true figure was 0 to 33%.
- Not checked: whether the other account has had the same kind of reset.

**Decisions.**

- Owner, 2026-12-23, to the three questions put to them: "1- ok" (the browser tests' phone size becomes 412 px in place of 390 px; built in Slice 95), "2, ok, but you have to read the plan and check which parts is already planned and how this work is fit with the rest, then plan it" (the work in the owner's config repo), "3- agreed" (the "since the weekly window started" range is dropped, as the mock shows).
- Owner's request: "Nothing from either old page is dropped; the per-token-kind tables and the sources section are folded sections." Part F lists every old section and where it lands.
- Owner's request: never one blended percentage; "Most room: <account>" replaces the summed room left; "% of the cap" needs one account picked and each row still says what it cost its own account; the forecast is per account, in its card; a reading older than an hour gets the orange warning.
- The mock wins over this text wherever they differ (`#### Design`, below).
- Decided by the planning session, 2026-12-23:
  - A reading at or under the low mark that follows a higher peak in the same window starts a new stretch when the reading after it is also under the old peak. One low reading alone is held back, so a single bad reading still cannot wipe the line. This is derived at read like the rest of the cap state; nothing is stored. The chart marks such a moment as a reset.
  - The Consumption address keeps working and opens Usage.
  - The Measures tab is added by Slice 92, not here: this slice ships three tabs until that page exists.
  - Night-run sessions are grouped by the night label the sessions already carry in their role; part G reads what the samples hold before choosing the field.
  - New colour values go into `PALETTE_KEYS` (`src/config.ts`) and `config/board.example.json` in the part that first uses them, from `canvas.json` `notes.dark`; no colour is written in a component.

#### Design (Usage mocks: `Usage.dc.html`, `UsagePhone.dc.html`, the Usage states in `WorkStates.dc.html`, added 2026-12-23)

Two page frames (desktop light 1440, phone dark 412) and the Usage states. Where the mock differed from the first text of this slice, the text below the list of parts now follows the mock. Line numbers are those of the sections table in `docs/design/README.md`: h1 and Accounts 26, account b 28, default 36, Who used it 46, What to change 64 (suggestions 66 to 68), rates 71; phone the same lines; `WorkStates.dc.html` 19. Every exact value not listed here is read from those files. Every colour in the mock and in `notes.dark` already has a palette key: **no palette key is added by this slice**. The names, numbers and dates in the mock are made up and are filled from real data.

- **Page (A).** Desktop max width 1240px, padding 32px 32px 64px, gap 22px, body 14px. Phone padding 12px 12px 40px, gap 16px. h1 "Usage" 26px/700, letter spacing -0.02em; under it 13px `muted` "How much room each account has, who used it, and what to change · updated 13:57".
- **Section headings (A).** 17px/700, each with a 13px `muted` line: "Accounts" / "each subscription has its own cap and its own reset; they are never blended"; "Who used it" / "1,040 M tokens in the last 7 days · one chart and one list, split the way you pick"; "What to change" / "from the optimiser · week of 21 Dec · estimates, could be 10 to 20% off"; "What 1% of the week costs" / "per model, per account, because the plans differ".
- **Controls (C).** Three segmented controls, gap 8px, wrapping: Time range "24 h", "7 days", "30 days"; Account "All accounts", "b", "default"; Environment "All", "laptop", "cloud" (names from real data). Container padding 3px, radius 10px, 1px `hairline`; buttons min height 44px, padding 0 12px, radius 8px, 13px; the picked one `tabOn`, 600.
- **Account cards (B).** Flex `1 1 320px`, gap 12px, radius 14px, padding 16px, inner gap 10px. Head: account name 16px/700, plan chip 12px (padding 1px 8px, radius 6px, `chipBg`/`sub`), "weekly window" 12px `muted` at the right. Percent 38px/700 with "used" 14px `sub`. Bar 10px high, radius 5px, on `track`. "8% left · resets Fri 25 Dec, 15:00 (in 2 days)" 14px/600.
- **Card chart (B).** An SVG, viewBox 0 0 300 70, label "This window so far and its pace": a dashed 100% line (`bugFg`, 1px, dash 4 3, y 6), a base line (`track`, y 56), the window so far as a 2px line, the projection as a dotted line (dash 2 4), a dot of radius 3.5, "window start" and "reset" 10px `muted`.
- **Pace and short window (B).** Pace line 13px/600: "At this pace it runs out Thu 24, about 09:00" or "At this pace it ends near 72% (62 to 82%)" (`doneFg`). The percent, the chart line and the pace line are `bugFg` when the pace says the cap runs out before the reset; else the percent and line are `text` and the pace line `doneFg`. Then 13px `sub`: "Short window: 15% used · resets in 23 min", or "Short window: not reported for this plan".
- **Reading age (B).** Older than an hour: 12px/600 `needFg` with a 14px circled exclamation mark, "Last reading 2 days old (Mon 21, 22:23): no session has reported from b since". Else 12px `muted`, "Reading taken 5 min ago".
- **Most room (B).** Under the cards, padding 12px 14px, radius 12px, `goodBg` with `goodBd`, 14px: "Most room: default." (`doneFg`, strong) " 91% left until Tue 29 Dec. b has 8% left until Fri 25 Dec."
- **Who used it, head (D).** One card, radius 14px, padding 16px. "Split by" segmented control (buttons 36px, scrolls sideways when narrow): "Thread", "Project", "Agent kind", "Model", "Token kind", "Environment". At the right a measure control: "Tokens" / "% of the cap". Note 12px `muted`: "Tokens per 6 hours. “% of the cap” needs one account picked, because 1% of one plan is not 1% of another; each row still says what it cost its own account."
- **Chart (C, D).** Legend 12px, gap 6px 14px, swatches 14x3px radius 2px, the top rows of the list and "Everything else" (`otherC`). SVG viewBox 0 0 1000 300, grid lines on `track`, y labels and x days 12px `muted` (phone: every second day). Lines 2px; on the desktop the three biggest carry a label at their right end, the phone has none. Resets: dashed lines (4 4, 1.5px, `muted`) with 11px/600 `sub` labels "b reset", "default reset". Accessible label like "Tokens per 6 hours by thread over the last 7 days; the two night runs are the peaks. The list below has the totals."
- **List rows (D, E, G).** Buttons, min height 56px, top border `track`, padding 10px 0, columns `14px 12px minmax(0,1fr) auto`, gap 4px 10px: a chevron (14px) on a row that unfolds, else a 14px gap; a 10px swatch; name 600; meta 12px `muted` ("example-app · 23 slice sessions · laptop", "example-app · chat · laptop · 2 helpers", "chats · desktop and phone", "41 threads · 3 projects"). Chips: "account default", then "6.1% of default" or "38% of b" 12px `sub`; "Everything else" has the chip "both accounts". Right column min width 180px (phone 84px): tokens 700, "· 40%" 500 `sub`, a 6px bar on `track` in the row's series colour. Below the rows: "Show all 46 threads".
- **What to change (F).** Cards flex `1 1 300px`, radius 12px, padding 14px, gap 6px; a suggestion on `findBg`/`findBd`, an applied one on `goodBg`/`goodBd`. Kicker 11px/700 "Suggestion" (`findFg`) or "Applied", then "Rough guess" or "Fairly sure" (600, `muted`; "Applied" on the applied card). Title 15px/600. Saving 13px/600: "Saves about 39 M tokens a week: 8 points of b, 0.6 of default"; the applied card says "Predicted −70% for the main session · measured −74% after 14 h" (`doneFg`). Meta 12px `sub`: "31 runs · plan/sync · night runs on both accounts"; applied: "Applied Fri 18, 23:10 · marked on the chart". An 18px checkbox in a 44px label, "Show in default’s forecast"; a "Details" button (44px, padding 0 14px, radius 10px, 1px `hairline`, `card`, 13px/600). The applied card has "Details" only.
- **Folded suggestions (F).** A button, min height 48px, radius 12px, `card`: "3 more with no saving figure yet" (600) and "The optimiser found a pattern but could not put tokens or time on it" (12px `muted`).
- **What 1% costs (F).** A card with a 13px table that scrolls sideways when narrow: columns "Model", "b · [PLAN B]", "default · [PLAN A]"; rows such as "model-large", "3 M tokens", "40 M tokens"; a thin figure reads "60 M tokens · rough", a missing one "not enough data yet". Note 12px `muted`: "All token kinds at this week’s mix. Fresh input, cache write, cache read and output are weighed on their own."
- **Folded sections (F).** Buttons like the folded suggestions: "Per token kind, and one token compared across models" / "The full tables from the old Usage page"; "Where the usage comes from" / "Reported per environment · 8% of b’s growth and 3% of default’s is not explained by any report". The old sections the mock does not draw go into a third one of the same look, "Totals, cap line and cost per task": the totals tiles (Used, Biggest, Impact), the cap line, task cost and agent-kind cost.
- **Tabs.** The mock draws four tabs; three are built here, "Measures" comes with Slice 92. The bar is `tabBg`, padding 4px, radius 12px; tabs min height 44px, radius 9px; on the phone the label is "Active", not "Active work" (sticky and widths: Slice 95).
- **States (A).** `WorkStates.dc.html`: loading after 500 ms (skeleton blocks of 80px, 150px and 110px, "Loading usage…"); empty "No usage reported yet" / "Tokens and cap readings appear once a client sends its first report."; "Not enough data for an estimate yet" / "Only 3 stretches so far inside one window on [PLAN NAME]. Tokens and cap readings still show above."; "Couldn’t load usage" with the reason and "Retry".

Chosen where the mock is silent: one forecast checkbox per card, naming the account picked in the Account control, or with "All accounts" the account the forecast is priced for today.

New strings (English only): the section lines, the pace, reading-age, "Most room", short-window, split, measure, folded-section and forecast strings above.

**Plan changed to match the mock (2026-12-23):** the fourth heading is "What 1% of the week costs", not "Rates"; the account card also shows the plan, the small pace chart and the short window; three controls (range, account, environment) and the "Tokens / % of the cap" switch; the cap line is no longer a section of its own (the per-account chart takes its place in Accounts; the old line is kept folded); the applied suggestion stays in the list as a green card.

**A. The merged page**

**Touches, part A:** `web/src/ViewTabs.tsx`, `web/src/route.ts`, `web/src/App.tsx`, `web/src/UsagePage.tsx`, `web/src/ConsumptionPage.tsx`, `web/src/usage.css`, `web/src/strings.ts`, `e2e/usage.spec.ts`, `e2e/consumption.spec.ts`

**Waits for:** none

- [ ] **A1.** Tabs become Board, Active work, Usage. The Consumption address opens Usage. The Usage page gets the mock's header line and its four headings in order (Accounts, Who used it, What to change, What 1% of the week costs), each with its line, and every section of both old pages is shown under the heading it belongs to, unchanged inside. Loading, empty, not-enough-data and failed states follow `WorkStates.dc.html`.
- [ ] **A2.** e2e: the tab bar, the redirect, the four headings in order, and every old section still on the page (one assertion per section named in *Read*, above).

**B. Accounts**

**Touches, part B:** `src/domain/cap.ts`, `src/domain/forecast.ts`, `src/application/usage.ts`, `src/application/consumption.ts`, `src/api/usageDto.ts`, `web/src/CapTiles.tsx`, `web/src/ForecastCard.tsx`, `web/src/usageApi.ts`, `web/src/strings.ts`, `web/src/usage.css`, `web/src/theme.ts`, `src/config.ts`, `config/board.example.json`, `test/cap.test.ts`, `test/usage.test.ts`, `test/forecast.test.ts`, `e2e/usage.spec.ts`, `e2e/usageFixture.ts`

**Waits for:** A (fills its Accounts heading)

- [ ] **B1.** The reset rule, with a test built from the shape found live: 92%, then 0%, 1%, 2% with the same reset time is a reset and the line follows the new readings; one 0% reading followed by 93% is still dropped. `test/cap.test.ts` also keeps today's cases.
- [ ] **B2.** One card per account as in *Design*: its own cap, plan, reset time, small chart, pace with its range, short window, reading age and forecast (`forecastOf` run per account). No figure on the page mixes accounts.
- [ ] **B3.** The "Most room: <account>" paragraph replaces the summed room left; `roomLeft()` and its DTO field go, and the root `CLAUDE.md` line on the combined view is rewritten to say which account has the most room.
- [ ] **B4.** A reading older than an hour gets the orange warning with its age and time; a newer one reads "Reading taken N min ago".
- [ ] **B5.** After the deploy: the live page shows account b's weekly figure equal to its newest stored reading. Written here with the two numbers.

**C. Calendar ranges and reset marks**

**Touches, part C:** `src/domain/usage.ts`, `src/application/usage.ts`, `src/application/consumption.ts`, `web/src/UsageControls.tsx`, `web/src/CapLine.tsx`, `web/src/ConsumptionChart.tsx`, `web/src/strings.ts`, `test/usage.test.ts`, `test/consumption.test.ts`, `e2e/usage.spec.ts`

**Waits for:** A (changes its range control)

- [ ] **C1.** The three segmented controls of *Design* (range, account, environment). The ranges are 24 h, 7 days and 30 days, as calendar ranges; the `window` range goes from the server, the page and the tests. Buckets still come only from `bucketsBetween`.
- [ ] **C2.** Each account's reset is marked on the chart, named by account ("b reset"), including a reset found by B1's rule when part B is in.

**D. Who used it**

**Touches, part D:** `src/application/usage.ts`, `src/application/consumption.ts`, `src/api/consumptionDto.ts`, `src/api/usageDto.ts`, `web/src/ConsumptionChart.tsx`, `web/src/ConsumptionTable.tsx`, `web/src/consumptionApi.ts`, `web/src/strings.ts`, `web/src/usage.css`, `test/consumption.test.ts`, `e2e/consumption.spec.ts`, `e2e/consumptionFixture.ts`

**Waits for:** A (fills its Who used it heading), C (uses its ranges)

- [ ] **D1.** One response gives the chart and the list for a chosen split: thread, project, agent kind, model, token kind, environment. Project is new on the server, derived from the task key through `resolveProject`.
- [ ] **D2.** One chart and one list with the "Split by" switch, as in *Design*: legend, reset marks, three end labels on the desktop, the top rows with their meta line and bar, "Everything else" and "Show all N".
- [ ] **D3.** Each row names its account and what it cost that account. "% of the cap" is offered only with one account picked; with none picked the note under the switch says why.

**E. Thread names**

**Touches, part E:** `src/domain/threads.ts`, `plugin/scripts/usage-report.mjs`, `test/threads.test.ts`

**Waits for:** none

- [ ] **E1.** `threadNameOf` names a thread by its card title, else the card's outcome, else the session's custom title, else "Unnamed session <id>". The start of the first prompt is never a name: the plugin stops sending it as the label and the server ignores a stored one.

**F. What to change, what 1% costs and the folded sections**

**Touches, part F:** `web/src/SuggestionsColumn.tsx`, `web/src/CapCostSection.tsx`, `web/src/TokenKindsTable.tsx`, `web/src/SourcesSection.tsx`, `web/src/UsagePage.tsx`, `web/src/ConsumptionPage.tsx`, `web/src/strings.ts`, `web/src/usage.css`, `e2e/usage.spec.ts`, `e2e/consumption.spec.ts`

**Waits for:** A (rearranges the sections it placed), B (rates per account use its account cards' data)

- [ ] **F1.** What to change: suggestions with a saving in tokens, points or time are cards with the saving per account, applied ones included; the rest go in the folded list "N more with no saving figure yet". `suggestionsOf` still chooses them; the page only splits the list. "Details" opens the drawer as today.
- [ ] **F2.** "What 1% of the week costs": per model and per account in one table (today the section hides when several accounts show).
- [ ] **F3.** The folded sections of *Design*: the per-token-kind tables with one token compared across models, where the usage comes from (sources and "when"), and "Totals, cap line and cost per task". This file gets a list of every section of both old pages and where it now is; a section is never removed.
- [ ] **F4.** The now-unused Consumption page shell is removed; its parts live on in Usage.

**G. A night run is one row**

**Touches, part G:** `src/application/consumption.ts`, `src/domain/threads.ts`, `plugin/scripts/usage-report.mjs`, `web/src/ConsumptionTable.tsx`, `web/src/strings.ts`, `test/consumption.test.ts`, `test/threads.test.ts`, `e2e/consumption.spec.ts`

**Waits for:** D (adds a grouped row to its list), E (uses its names)

- [ ] **G1.** Read which field of a usage sample holds a night session's night label today and write it here; if none does, the plugin's usage report sends the session's role.
- [ ] **G2.** With Split by thread, the sessions of one night are one row ("Night run · Tue 22 Dec", with a chevron) that unfolds into its sessions; the row's figures are the sum of its sessions, per account.

**Verification.**

- `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`.
- B5's live reading.
- After the deploy, on the live page: the four headings, two account cards with their own reset and reading age, no blended percentage, and Split by each of the six ways. Written here.
