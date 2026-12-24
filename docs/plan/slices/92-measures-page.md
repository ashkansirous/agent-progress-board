### Slice 92 — A Measures page: the numbers a measuring script reported, per agent and per night run

*Planned.*

**Untried:** none

**Starts after:** the measuring script exists in the owner's config repo (its output shape is this slice's input; item 1 writes that shape down from the script's real output, not from a guess).

**Touches:** `migrations/0019_measure_reports.sql` (new), `src/mcp/tools.ts`, `src/mcp/schemas.ts`, `src/mcp/instructions.ts`, `src/application/measures.ts` (new), `src/domain/measures.ts` (new), `src/infrastructure/d1Repository.ts`, `src/api/router.ts`, `plugin/scripts/report-measures.mjs` (new), `plugin/scripts/report-measures.test.mjs` (new), `plugin/skills/agent-board/SKILL.md`, `web/src/MeasuresPage.tsx` (new), `web/src/MeasuresTable.tsx` (new), `web/src/measures.css` (new), `web/src/strings.ts`, `web/src/App.tsx`, `web/src/route.ts`, `web/src/ViewTabs.tsx`, `web/src/api.ts`, `test/measures.test.ts` (new), `e2e/measures.spec.ts` (new), `docs/clients.md`, `CLAUDE.md`, `README.md`

**Why.** The owner runs agents on different models and effort settings and has a script (in their own config repo, outside this repo) that computes one set of measures per kind of job: for an implementation job the failed or repeated attempts, the minutes it took and the findings its first review came back with; for a night run, per slice, whether it finished, how long each step took, the tries and the hand-overs. Those numbers are shown in the chat by a report. The owner asked (2026-12-23) whether the board gets anything from that work, and answered "yes" to planning a page for the measures.

In the config repo, its Slice 570 is where the measuring script gains the per-night output (with test runs and test minutes), and that slice's item 6 sends the reports to the board.

Read 2026-12-23 from `origin/main` (`dbfe044`):

- The board has no page for runs or process figures: `process_stats` and `query_runs` are MCP tools only; the pages are Board, Active, Consumption, Usage and Setup (`web/src/ViewTabs.tsx`, `web/src/App.tsx`).
- The only write path is an MCP tool (`CLAUDE.md`, *One contract: MCP*); there is no tool or table that stores a reported document; an item's `details_md` holds 20,000 characters (`src/mcp/schemas.ts`).
- The next free migration is `0019`.
- Pages read through GET routes behind the Access check (`src/api/router.ts`).

**Decisions.**

- Owner, 2026-12-23, to "do you want a dashboard page for the measures planned now as a new slice ... or left until [the measuring and reporting work is] built?": "yes". Read by the planning session as: plan the page now.
- Owner's rule for the measures, 2026-12-23: "a skill is undeterministic usually so if they aim for the same result, something we can implement with code/script is better." So the page shows only what the script reported: **the Worker and the page compute no measure.** They may sort, filter and pick which reported periods to put side by side; a number the report gave as missing is shown as "not recorded" with the report's reason.
- Decided by the planning session, not put to the owner:
  - A report is stored as it was sent (one row per project, report kind, and period), which keeps the usage rule's sense (the tables hold what was reported); nothing derived from it is stored.
  - "The page is built only from the components and the visual values the Consumption and Usage pages already take from `docs/design/` (tables, tabs, the period control, the state panels). It adds no new visual value. A design the owner brings for this page replaces that." (The mock supersedes this: the owner brought the design, `#### Design` below.)
  - The report carries no project name the board's config does not already know (`resolveProject`), and this repo's fixtures and examples use made-up projects and agent names.
  - The push from the owner's script is a call of the plugin's new script; wiring that call into the owner's night run is work in the owner's config repo, not here.

#### Design (Measures mocks: `Measures.dc.html`, `MeasuresPhone.dc.html`, added 2026-12-23)

Two frames (desktop light 1440, phone dark 412); they replace the plan's "no new visual value" line. Lines from the sections table in `docs/design/README.md`: h1, Agents and Night runs 26, the open night 27. `canvas.json` `notes.measuresNote` explains it. No palette key is added. Agent names, figures and dates are made up. The artboard draws the Agents and the Night runs sections together while "Agents" is picked, so that both can be seen: the control shows one at a time.

- **Tabs.** Board, Active work, Usage, Measures: Measures is the fourth.
- **Header.** h1 "Measures"; "The numbers your measuring script reported. The board works none of them out · reported Wed 23 Dec, 06:12".
- **Controls.** Three segmented controls (44px, 13px): "What to show" "Agents" / "Night runs"; "Project" one button per project and "All projects"; "Period" "This week" / "Last week" / "30 days".
- **Agents, desktop.** h2 17px/700 "Agents" with "Mon 21 to Wed 23 Dec · “was” is the period before, Mon 14 to Sun 20" (phone: "… “was” is the period before"). One card (radius 14px, padding 16px) with a 13px table that scrolls sideways when narrow. Columns: "Agent · model and effort that ran", "Jobs", "Failed or repeated tries", "Time per job", "Findings at first review", "Test runs per job", "Test time per job". Row head: the agent (600) over "model-large · effort high" (12px/500, `sub`). Cell: the value 700 over "was 7" 11px `muted`; "—" or "not recorded" 400 `muted`. Cells padding 10px 12px, top border `track`; headers 500 `muted`, padding 0 12px 8px. A cell with no earlier figure has no "was" line.
- **Agents, phone.** One card per agent: name 15px/700, model and effort 12px `sub`, two columns (gap 6px) of tiles (padding 8px 10px, radius 8px, `page`): label 11px `muted`, value 700, "was N" 11px.
- **Night runs.** h2 "Night runs" with "one block per night, one row per slice". The newest night is open: h3 16px/700 "Night of Tue 22 Dec", chips "23:30 to 06:10", "model-large · effort high", "account default"; a 14px summary "3 finished" (`doneFg`, strong) · "1 parked" (`needFg`, strong) "· 1 not started · 5 h 57 min of work · 3 hand-overs · 1 step-in from you".
- **Slice rows.** Top border, padding 12px 0, gap 8px: the title 700 ("Slice 9: Export to PDF"), the result 12px/700 "Finished" (`doneFg`), "Parked" (`needFg`) or "Not started" (`muted`), the total "1 h 24 min" 700; "Minutes per step: implement 38 · review 12 · fix 9 · tests 22 · merge 3" (12px `sub`; a step may repeat; none: "Minutes per step: —"); a grid of five columns (phone two), gap 8px 16px, 13px, labels 11px `muted`, values 600: "Tries", "Hand-overs · cause" ("0", "1 · context ran out", "2 · review failed twice"), "Your step-ins" ("0", "1 · you answered a question"), "Test runs · test time" ("3 · 22 min", "4 · not recorded", "—"), "Tokens by model" ("large 310k · mid 120k").
- **Older nights.** Folded buttons (min height 48px, radius 12px): "Night of Mon 21 Dec" / "6 finished · 0 parked · account b · 7 h 12 min of work".
- **Footnote.** 12px `muted`: "“Not recorded” means the script’s report left the number out. “—” means the measure does not apply to that job."
- **States.** Not drawn for this page: loading after 500 ms, empty ("no report yet" with the command that sends one) and error take the look of the states in `WorkStates.dc.html`. The report's reason for a missing number is not drawn; it is the cell's tooltip.

Because the Worker and the page compute nothing, every summary figure above (the night's counts, work time, hand-overs and step-ins, and each "was" value's own report) comes from a field of a report.

New strings (English only): all the headings, column names, control labels, results and the footnote above.

**Plan changed to match the mock (2026-12-23):** the look comes from these two artboards; the page gains test runs, test time, jobs, the night's times, model, account, summary, step-in text and folded older nights; "All projects" and the three periods; see the list below.

**Work.**

- [ ] 1. The contract, written into this file first from one real output of the measuring script: the report kinds (`agents` for a date range, `night` for one night run), the fields of each, and the size of a typical and a large report. The `agents` fields include, per agent: model, effort, jobs, failed or repeated tries, time per job, findings at first review, **test runs** and **test time** per job; each number is a value, "not recorded" (with a reason) or "does not apply". The `night` fields include: start and end, model and effort, account label, the counts finished, parked and not started, total work time, hand-overs, owner step-ins, and per slice: title, result, total time, minutes per step in order, tries, hand-overs and cause, step-ins and what they were, **test runs**, **test time**, tokens by model. Then the MCP tool `report_measures` (write scope): project, kind, period start and end, the model and effort settings in force, and the report body; one upsert keyed by project, kind and period; times normalised to UTC; a body over the size limit is refused with the limit in the message. Migration `0019`. A read tool `get_measures` returns the reports of a project and kind, newest first.
- [ ] 2. `plugin/scripts/report-measures.mjs <file.json>`: reads the script's output file, sends it with `report_measures`, fails open (short timeout, swallows errors, exit 0), with tests against the fake server the other plugin scripts use. The rules text in `src/mcp/instructions.ts` and the plugin's `SKILL.md` gain the one line on when to call it, changed together; `docs/clients.md` gets the tool.
- [ ] 3. `GET /api/measures?project=&kind=&from=&to=` behind the Access check, calling the same application function as `get_measures`; no project means all projects.
- [ ] 4. The Measures page, the fourth tab (Board, Active work, Usage, Measures), built as in *Design*: the "What to show", "Project" (with "All projects") and "Period" controls; **Agents** as a table on the desktop and cards on the phone, with model and effort, test runs, test time and the period before beside each number; **Night runs** with the newest night open, one row per slice (finished, parked or not started, total time, time per step, tries, hand-overs and cause, step-ins, test runs and test time, tokens by model) and older nights folded. Loading state for a wait over 500 ms, an empty state ("no report yet" with the command that sends one), an error state.
- [ ] 5. Tests: Vitest for the tool, the upsert key, the size refusal and the route; an e2e spec for the page's loaded, loading (with `e2e/loadingClock.ts`), empty and error states on made-up data, on the desktop and at the phone size. After the deploy: one real report sent with the plugin script and read back on the live page, the figures equal to the script's file; written here.

**Verification.**

- `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`.
- Item 5's live reading after Workers Builds has deployed the merge.

## Changed 2026-12-23 (design refresh)

1. Decision. Old: "The page is built only from the components and the visual values the Consumption and Usage pages already take from `docs/design/` (tables, tabs, the period control, the state panels). It adds no new visual value. A design the owner brings for this page replaces that." New: the same sentence, kept and marked "(The mock supersedes this: the owner brought the design, `#### Design` below.)"
2. Work item 1. Old: "the report kinds (`agents` for a date range, `night` for one night run), the fields of each, and the size of a typical and a large report." New: the same, plus "The `agents` fields include, per agent: model, effort, jobs, failed or repeated tries, time per job, findings at first review, **test runs** and **test time** per job; each number is a value, "not recorded" (with a reason) or "does not apply". The `night` fields include: start and end, model and effort, account label, the counts finished, parked and not started, total work time, hand-overs, owner step-ins, and per slice: title, result, total time, minutes per step in order, tries, hand-overs and cause, step-ins and what they were, **test runs**, **test time**, tokens by model." Mock lines: "Test runs per job", "Test time per job", "Test runs · test time", "3 finished · 1 parked · 1 not started · 5 h 57 min of work · 3 hand-overs · 1 step-in from you".
3. Work item 3. Old: "calling the same application function as `get_measures`." New: the same, plus "no project means all projects." Mock line: "All projects".
4. Work item 4. Old: "The Measures page (a tab beside Usage): a project and period control; **Agents** shows one row per agent with its measures, the model and effort that ran, and the previous reported period beside it; **Night runs** shows one night per block and one row per slice: finished or parked, total time, time per step, tries, hand-overs and their cause, the owner's step-ins, tokens by model. Loading state for a wait over 500 ms, an empty state ("no report yet" with the command that sends one), an error state; phone width follows the Consumption page." New: "The Measures page, the fourth tab (Board, Active work, Usage, Measures), built as in *Design*: the "What to show", "Project" (with "All projects") and "Period" controls; **Agents** as a table on the desktop and cards on the phone, with model and effort, test runs, test time and the period before beside each number; **Night runs** with the newest night open, one row per slice (finished, parked or not started, total time, time per step, tries, hand-overs and cause, step-ins, test runs and test time, tokens by model) and older nights folded. Loading state for a wait over 500 ms, an empty state ("no report yet" with the command that sends one), an error state." Mock: `MeasuresPhone.dc.html` (the phone no longer follows the Consumption page), "Not started", "What to show".
5. Work item 5. Old: "on made-up data." New: "on made-up data, on the desktop and at the phone size."
6. Touches. Old: without them. New, added: `web/src/measures.css` (new), `web/src/strings.ts`.
7. Added: the line on the config repo's Slice 570, and the `#### Design` subsection. Old: none.
