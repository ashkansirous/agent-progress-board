### Slice 69 — A shipped fix shows on the chart with its measured impact

*Built 2026-12-02, merged as PR #246 (3dde5cc); live checks not yet run (see Not yet verified).*

*Planned 2026-11-29 (Consumption request, goal 1: "the impact of a fix straight away"). Needs Slice 68.*

**Product:** agent-progress-board.

**Migrations:** 0014

**Touches:** new migration `migrations/0014_fixes.sql`, `test/migration0014.test.ts`, `test/mcp.test.ts`, `test/mcpInstructions.test.ts` (tool list, rules length cap), `e2e/consumptionFixture.ts` (widened at build, 2026-12-02), `src/api/router.ts` (only if a route is needed), new `src/domain/impact.ts`,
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
10. **Review pass 2 (coordinator, 2026-12-02):** (a) zero runs since the merge shows "no runs since the fix" (no rate,
    never -100%). (b) The tile measures the first target that has a process (amends Decision 8: the marker still names
    the first target; the tile names the measured one); with none it says "no earlier runs to compare". (c) "Before"
    and "since" are two separate reads, each with its own row limit and its own cut; a cut read counts only the hours
    its rows cover, and the tile says "partial" when either is cut. (d) Every repeat `report_fix` re-runs the marking
    from the stored fix (idempotent), so a rerun of `report-fix.mjs` retries a card that was not marked. (e) A `Fix for:`
    value that is neither a finding key nor a process key (lower-case words joined by "/", at least one "/" as in the
    board's keys such as `slice/implement`; a bare word like `login` is no process), or is a placeholder such as
    `none`, is skipped with a stderr line.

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

- [session] After the first real `Fix for:` merge, the board's `fixes` row holds GitHub's `mergedAt` (read back).
- [chrome] The Consumption page shows the fix marker and the impact tile on the live board after the release.
- [owner] The owner's shipping step calls `report-fix.mjs` after a merge (planned in the owner's config repo).

#### From review

- `reviews/pr-246-high.md` findings 9/9 read: all 9 fixed (second `report_fix` marks from the stored fix, `why` kept, partial flags on cut reads, `step_runs` indexes in 0014, range compared as moments, one lookup for finding cards, null rates without a process, tile verb from the change, marker label spacing).
- `reviews/pr-246-medium.md` findings 7/7 read: 6 fixed; the seventh has its own line below.
- `reviews/pr-246-check-medium.md` findings 5/5 read: 4 fixed; the fifth has its own line below.
- `reviews/pr-246-check-2-medium.md` findings 5/5 read: #1 fixed; #2 to #5 left open as follow-ups (below).
- `reviews/pr-246-check-3-medium.md` findings 4/4 read: no crash, data loss, security, privacy, loading or rule-break finding (passes converged); all four are follow-ups: #1 `Fix for: n/a` becomes a process target (report-fix.mjs:62); #2 the impact tile hides when the range has no usage (ConsumptionPage.tsx:194); #3 up to 5,001 runs read twice per request (fixes.ts:166); #4 a tiny before-window inflates the before rate with no caveat (impact.ts:125).

- Skipped #6 (`reviews/pr-246-medium.md`): "`latest` ignores the range, so the tile can describe a fix with no marker on the chart; plus a card read and up to 5000 run rows per poll." - Decision 5: the tile "shows the latest fix", not the latest in range; the read is one bounded query per page load.
- Skipped #4 (`reviews/pr-246-check-medium.md`): "web/src/ConsumptionPage.tsx:191, nit (other). Empty range returns the empty card, so no fix marker or tile shows; confirm against the mock." - Decision 5: the marker shows for every fix in range; a range with no data has no fixes to mark.

#### Follow-ups

- `reviews/pr-246-check-2-medium.md #2`: `markApplied` (`src/application/fixes.ts:77`) returns applied for a Done archived finding but not_marked for an open archived one; check archived before the Done shortcut.
- `reviews/pr-246-check-2-medium.md #3`: a reopened finding marked again gets a second "Applied by" line; replace the existing leading line.
- `reviews/pr-246-check-2-medium.md #4`: a tiny `beforeHours` in `src/domain/impact.ts:199` gives a huge before-rate and a misleading -99% change; mark an early read under about 1 hour.
- `reviews/pr-246-check-2-medium.md #5`: a repeat report re-validates `merged_at` before the stored fix is looked up, so a skewed retry is refused; look up `fixByKey` first.

#### For CLAUDE.md (lifted 2026-12-02)

- A fix's impact is only `impactOf` in `src/domain/impact.ts`; whether a finding is applied is derived at read from the `fixes` table, never stored; `report_fix` is idempotent by key and the fix time is GitHub's `mergedAt` (Slice 69: docs/plan/slices/69-fix-marker-and-impact.md).

## Notes moved from CLAUDE.md (2026-12-02)

- A fix's impact is only `impactOf` in `src/domain/impact.ts`; whether a finding is applied is derived at read from the `fixes` table, never stored; `report_fix` is idempotent by key and the fix time is GitHub's `mergedAt` (Slice 69: docs/plan/slices/69-fix-marker-and-impact.md).
