### Slice 69 — A shipped fix shows on the chart with its measured impact

*In progress (wave 2026-12-02), draft PR.*

*Planned 2026-11-29 (Consumption request, goal 1: "the impact of a fix straight away"). Needs Slice 68.*

**Product:** agent-progress-board.

**Migrations:** 0014

**Touches:** new migration `migrations/0014_fixes.sql`, `test/migration0014.test.ts`, `src/api/router.ts` (only if a route is needed), new `src/domain/impact.ts`,
`src/application/fixes.ts`, `src/application/consumption.ts`, `src/infrastructure/d1Repository.ts` (fix statements),
`src/mcp/tools.ts` and `src/mcp/schemas.ts` (`report_fix`), `src/mcp/instructions.ts` and
`plugin/skills/agent-board/SKILL.md` (one rules line, mirrored), new `plugin/scripts/report-fix.mjs`,
`src/api/consumptionDto.ts`, `web/src/ConsumptionPage.tsx`, `web/src/ConsumptionChart.tsx` (fix marker), new
`web/src/ImpactTile.tsx`, `web/src/strings.ts`, `docs/clients.md`, `test/impact.test.ts`, `test/fixes.test.ts`,
`e2e/consumption.spec.ts`.

## Why

The owner wants to see straight away whether a fix cut usage. Nothing records a fix today: no merge time, PR link
or finding-to-PR link exists (grounding 2026-11-28).

## Decisions

- **Owner review done (owner, 2026-12-02):** the owner answered "yes" to building Slices 68-72 as planned (the open points listed to them: the Consumption tab and its mock, the "Fix for:" line and 7-day impact, the confidence labels, the 12-hour forecast wait and band, page-only ticks, and the `BOARD_CONFIG` colour change). The waves may build them.

1. **What records the fix time (decided 2026-11-29, owner did not object):** a merged change whose description has a
   line `Fix for: <finding key | process key>` (one or more) is a fix. After the merge, the shipping step runs
   `plugin/scripts/report-fix.mjs <pr url>`, which reads the PR's `mergedAt`, title and those lines from GitHub and
   calls the new MCP tool `report_fix` {key (from the PR url), merged_at, link, title, targets: [{finding_key} |
   {process}]}. The fix time is GitHub's `mergedAt`, never the report time. Fail open (short timeout, exit 0).
   The owner's shipping step calling it is planned in the owner's config repo (its own slice there).
2. **Stored as reported:** table `fixes` (key, merged_at UTC, link, title, targets JSON, reported_at); `report_fix`
   is idempotent by key. Owner write scope only, through the one OAuth path. No derived value is stored.
3. **A finding named in `Fix for:` is marked applied** at that merge time (finding card status done with the
   applied marker, never the optimiser's close marker); Slice 72 shows it.
4. **What the impact compares (approved 2026-11-29, answer 1):** the cost per hour of the targeted kind of step
   (the process key, or the finding's process), across all threads, before against since the merge. Cost is points
   of the cap from step cost rows (`costOf` with the Slice 9 weights; tokens when the measure is Tokens). "Before" is
   the 7 days before the merge (less if less data); "since" is the merge to now. The text names the thread that used
   that process most. One rule, `impactOf` in `src/domain/impact.ts`.
5. **Shown when:** the marker shows for every fix in range; the impact tile shows the latest fix once there is at
   least 1 hour of data since it, with "N h of data", plus ", an early read" under 24 hours. Hidden on 30 days (mock).
   A fix whose process has no cost rows before it shows "no earlier runs to compare".
6. **The applied marker (wave coordinator, 2026-12-02):** "applied" is derived at read from the `fixes` table (a
   finding is applied when a stored fix names its key; the merge time is that fix's `merged_at`), never a stored flag.
   `report_fix` sets each named finding card to status done through the one application upsert, with `why` "Applied
   by <link>", and never writes the optimiser's close marker. Slice 72 reads applied through the same function.
7. **The finding's process:** a `{finding_key}` target uses the finding card's stored process key (as the optimiser
   wrote it on the card); a finding with none has no process and shows "no earlier runs to compare".
8. **Several `Fix for:` lines:** one fix per PR (key from the PR url) with all targets in its list; the impact tile and
   the marker name use the first target, the marker's tooltip lists all.
9. **Credentials of `report-fix.mjs`:** the same path and token the plugin's other report scripts use
   (`report-progress.mjs`); no new auth path (repo `CLAUDE.md`: one OAuth path). The fixes reach the page through the
   existing `/api/consumption` reply, so no new route is expected.

## Design

`Consumption.dc.html` (impact tile, lines 38-58; fix marker on the chart), `ConsumptionDark.dc.html`,
`ConsumptionPhone.dc.html` (marker label "Fix"), `ConsumptionMonth.dc.html` (marker, no tile). Copy: "Since the fix
to {name} ({day} {HH:MM})", "−74%", "{name} uses 0.08 points an hour, down from 0.31 · 14 h of data, an early read";
marker "Fix to {name} merged · {day} {HH:MM}". {name} is the fix's target name from data (the finding title's
thread or the process), never "main". Colours goodBg / goodBd / doneFg from config.

## Work items

1. Migration, repository statements, `report_fix` tool and schema; rules line in both mirrored copies.
2. `report-fix.mjs` (reads the PR with `gh`, fail open) with a test against a fake `gh`.
3. `impactOf` with tests (before and since rates, hours, early-read flag, no-earlier-runs case).
4. Marker and impact tile on the page, phone included; E2E with a fixture fix.

## Verification

- Unit: `impactOf` on fixture step runs; a repeated `report_fix` changes nothing.
- E2E: marker position equals the merge time's bucket; the tile text and the 24-hour flag.
- Live: after the first real `Fix for:` merge, the board's `fixes` row holds GitHub's `mergedAt` (read back).

## Not yet verified
