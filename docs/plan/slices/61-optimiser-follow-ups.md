### Slice 61 — Optimiser detector and discovery follow-ups

*Planned 2026-11-26 by plan-cleanup, moved out of Slice 57.*

**Product:** agent-progress-board.

*Checked 2026-11-26 by plan-cleanup-check against origin/main (8e7c155 is the last optimiser commit): keep open. All 7 items are still unbuilt (maxGap Infinity at detectors.mjs:168, `compactions === 0` at :291, `new Date(parsed.now)` unchecked at optimise.mjs:38). No waits, no outside events.*

*Checked 2026-12-03 by plan-cleanup-check against origin/main: close. All seven work items are built. The four check-medium nits are decided (kept). Skipped #6 (report note position) is obsolete: `reportNotes` in `optimise.mjs` now passes the ranking and context-bloat lines into `reportDetails` as `notes`, which keeps them whole and clips the finding lines, so no new slice. The one open live check is a `--file-findings` run, the owner's choice; it stays in unverified.md and does not hold the slice.*

*Built 2026-12-02, merged as PR #235 (4c960b5); fast checks green at fix 2 (602 plugin tests, lint, typecheck), run-checks rerun pending; one live check not yet done (below).*

**Touches:** `plugin/scripts/optimiser/detectors.mjs`, `plugin/scripts/optimiser/optimise.mjs`, the optimiser's config thresholds file (if the thresholds live outside these two), `plugin/scripts/optimiser/*.test.mjs`

**Migrations:** none.

## Decisions (coordinator, 2026-12-02, from the premise check)

1. Serial detector: `maxGap` comes from the thresholds config with a default of 30 minutes (`maxGapMinutes: 30`); never Infinity. A run joins a chain only when it starts within `maxGap` of the previous run's end.
2. Duplicate detector: "a fix ran between" means a different process key finished a step on the same card between the two runs; such a repeat is not flagged. Only back-to-back repeats on one card count.
3. Context bloat: a row with no `compactions` field is unknown and skipped; the report prints one line `context-bloat: <n> runs skipped, compactions not recorded` when n > 0. `0` still means none.
4. `--now`: an unparsable value exits 2 with `invalid --now: <value>` before any read.
5. Discovery: findings for a project found by discovery close after a full read of that project, the same as a named project; the discovery notice marks partial only the projects whose read was actually partial.
6. Ranking: findings rank by estimated tokens wasted per week (descending), ties by seconds wasted; the report header states that rule in one line. No mixed-unit sum.
7. `--now` (coordinator, 2026-12-02, after a second review strike, pr-235-medium #1 and #4): one parser reads both `--now <value>` and `--now=<value>`; a missing, empty or unparsable value exits 2 with `invalid --now: <value or (missing)>` before any read. No other path reads `--now`.
8. Closing cards of projects that discovery did not list (coordinator, 2026-12-02, after a second review strike, pr-235-medium #2): never decided from the discovery list. For each project that holds open finding cards but is missing from the discovery list, the script reads that project's runs itself (the same per-project read as a named project, Slice 57 Decision 13); it closes that project's gone cards only when that read is full. An empty or cut discovery list, a failed per-project read, or a `--runs-file` run closes nothing.

## Why

Slice 57's review passes left 7 follow-ups, skipped because the optimiser is report-only by default. They matter before
`--file-findings` becomes the default.

## Work

- [x] Serial detector: `maxGap` defaults to Infinity and a repeated process joins a chain (pr-217-check-medium #4).
- [x] Duplicate detector flags any repeat of the same process and label, even after a fix ran between (check-medium #5).
- [x] Findings never close for a project found only by discovery (check-2-medium #1).
- [x] In discovery mode the discovery notice marks every project partial (check-2 #2).
- [x] Context-bloat detector: treat missing `compactions` as unknown and say so, or use `!row.cost.compactions` (check-2 #3).
- [x] An invalid `--now` gives an Invalid Date; refuse it (check-2 #4).
- [x] Ranking sums seconds and tokens/100000, two units; rank by a stated rule (check-2 #5, high #8).

*Changed while building:*

- Serial chain: `maxGapMinutes` default 30 (finite values only; `maxGapSeconds` is still read), and the chain also ends when a process repeats (second half of the original finding, added after review).
- Duplicates: only back-to-back repeats on one card count, and `minRepeats` is applied to that back-to-back part.
- Context bloat: rows with no `compactions` are skipped, with one count line in the report.
- `--now`: one parser, `takeNow`, reads `--now v` and `--now=v`; a missing, empty or invalid value exits 2 (Decision 7).
- Discovery: a project's read is partial only when it really was. Cards of projects the discovery list did not name are closed only by that project's own full per-project read (Decision 8); an empty or cut list, a failed read or a `--runs-file` run closes nothing.
- Ranking: tokens per week, then seconds; savings are shown per week; the rule is one line on the report (`RANKING_RULE`).

Source: `docs/plan/slices/57-process-optimiser.md`, *From review*. The review files are `reviews/pr-217-*.md`.

#### From review

Three review passes, all read in full: high (8 findings: 7 fixed, #6 on the last line), medium (4 findings, all applied), check-medium (4 nits, below).

- check-medium #1 (`--now` exits 2 against "reporters fail open"): kept as is. Decisions 4 and 7 set exit 2, a usage error of a hand-run skill rather than a board report.
- check-medium #2 (`saving` per week, `numbers` at window size): numbers stay at window size beside the per-week savings.
- check-medium #3 (`minRepeats` only on the back-to-back part): kept; it is applied to the back-to-back part only.
- check-medium #4 (`closeIdleProjects` reads a bare `list_open`): kept: `closeIdleProjects` reads a bare `list_open`, as built.

#### Not yet verified

- [session] A real `--file-findings` run closes an unlisted project's gone cards only after that project's full per-project read.
- (Obsolete 2026-12-03: `reportNotes` feeds `reportDetails`; nothing left.) Skipped #6 (`reviews/pr-235-high.md`): "plugin/scripts/optimiser/optimise.mjs:115 (withReportNotes), nit. The ranking and context-bloat lines are added after `reportDetails` already clipped" - the fix needs `plugin/scripts/optimiser/report.mjs`, outside this slice's Touches; the lines still print, only their position is untidy, and the total stays under the board's limit.
