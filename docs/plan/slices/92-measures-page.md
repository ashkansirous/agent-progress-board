### Slice 92 — A Measures page: the numbers a measuring script reported, per agent and per night run

*Planned.*

**Untried:** none

**Starts after:** the measuring script exists in the owner's config repo (its output shape is this slice's input; item 1 writes that shape down from the script's real output, not from a guess).

**Touches:** `migrations/0019_measure_reports.sql` (new), `src/mcp/tools.ts`, `src/mcp/schemas.ts`, `src/mcp/instructions.ts`, `src/application/measures.ts` (new), `src/domain/measures.ts` (new), `src/infrastructure/d1Repository.ts`, `src/api/router.ts`, `plugin/scripts/report-measures.mjs` (new), `plugin/scripts/report-measures.test.mjs` (new), `plugin/skills/agent-board/SKILL.md`, `web/src/MeasuresPage.tsx` (new), `web/src/MeasuresTable.tsx` (new), `web/src/App.tsx`, `web/src/route.ts`, `web/src/ViewTabs.tsx`, `web/src/api.ts`, `test/measures.test.ts` (new), `e2e/measures.spec.ts` (new), `docs/clients.md`, `CLAUDE.md`, `README.md`

**Why.** The owner runs agents on different models and effort settings and has a script (in their own config repo, outside this repo) that computes one set of measures per kind of job: for an implementation job the failed or repeated attempts, the minutes it took and the findings its first review came back with; for a night run, per slice, whether it finished, how long each step took, the tries and the hand-overs. Those numbers are shown in the chat by a report. The owner asked (2026-12-23) whether the board gets anything from that work, and answered "yes" to planning a page for the measures.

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
  - The page is built only from the components and the visual values the Consumption and Usage pages already take from `docs/design/` (tables, tabs, the period control, the state panels). It adds no new visual value. A design the owner brings for this page replaces that.
  - The report carries no project name the board's config does not already know (`resolveProject`), and this repo's fixtures and examples use made-up projects and agent names.
  - The push from the owner's script is a call of the plugin's new script; wiring that call into the owner's night run is work in the owner's config repo, not here.

**Work.**

- [ ] 1. The contract, written into this file first from one real output of the measuring script: the report kinds (`agents` for a date range, `night` for one night run), the fields of each, and the size of a typical and a large report. Then the MCP tool `report_measures` (write scope): project, kind, period start and end, the model and effort settings in force, and the report body; one upsert keyed by project, kind and period; times normalised to UTC; a body over the size limit is refused with the limit in the message. Migration `0019`. A read tool `get_measures` returns the reports of a project and kind, newest first.
- [ ] 2. `plugin/scripts/report-measures.mjs <file.json>`: reads the script's output file, sends it with `report_measures`, fails open (short timeout, swallows errors, exit 0), with tests against the fake server the other plugin scripts use. The rules text in `src/mcp/instructions.ts` and the plugin's `SKILL.md` gain the one line on when to call it, changed together; `docs/clients.md` gets the tool.
- [ ] 3. `GET /api/measures?project=&kind=&from=&to=` behind the Access check, calling the same application function as `get_measures`.
- [ ] 4. The Measures page (a tab beside Usage): a project and period control; **Agents** shows one row per agent with its measures, the model and effort that ran, and the previous reported period beside it; **Night runs** shows one night per block and one row per slice: finished or parked, total time, time per step, tries, hand-overs and their cause, the owner's step-ins, tokens by model. Loading state for a wait over 500 ms, an empty state ("no report yet" with the command that sends one), an error state; phone width follows the Consumption page.
- [ ] 5. Tests: Vitest for the tool, the upsert key, the size refusal and the route; an e2e spec for the page's loaded, loading (with `e2e/loadingClock.ts`), empty and error states on made-up data. After the deploy: one real report sent with the plugin script and read back on the live page, the figures equal to the script's file; written here.

**Verification.**

- `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`.
- Item 5's live reading after Workers Builds has deployed the merge.
