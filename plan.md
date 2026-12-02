# Plan: agent-progress-board

One phone-friendly page that shows, per project, everything still open plus what finished in
the last 12 hours, so the owner sees at a glance what needs them. Coding agents keep it true:
state is read from each repo's plan docs, live events are pushed by agents and hooks, and both
merge on one stable key per item. The rule everything serves: **the board never blocks the
work it reports on** (reporters fail open), and **the public repo holds no private data**.

Source: the owner's phone scope "Agent Progress Board — online dashboard of work progress
across projects" (2026-11-15).

**The board exposes everything through MCP** (owner's decision at the desk, 2026-11-15): one
remote MCP endpoint is the only public contract, from Slice 1 on.

**The board is a stand-alone product** (owner, 2026-11-17, replacing "clients live in the repos that use
them"): a newcomer's Claude Code, with no background, installs and onboards itself from this repo alone.
The repo ships a Claude Code plugin (skill, hooks, reporter scripts, connection) and guides written for
Claude, both for connecting to a board and for setting up your own; every client piece moves here from the
owner's config repo. Decisions in [Slice 20](docs/plan/slices/20-plugin-connect.md); Slices 20 to 24.

## Status

| Slice | Title | Status | PR | Issue | File |
| --- | --- | --- | --- | --- | --- |
| 62 | A running step reports its cost, so tokens and context breaches show live | planned (not started; all three work items open, checked 2026-11-26) | | | [62](docs/plan/slices/62-running-step-cost.md) |
| 64 | A permission-prompt card names the tool and command | planned (item 1 open: live card of 2026-11-26 lacked the tool though cardText builds it; item 2 done, item 3 moved to Slice 66) | | | [64](docs/plan/slices/64-permission-card-names-tool.md) |
| 65 | Task-row and step-cost review follow-ups (from Slices 53 and 54) | planned (items 1-6 and 8 unbuilt; item 7 stat-failure part already built) | | | [65](docs/plan/slices/65-step-and-cost-follow-ups.md) |
| 71 | This week's cap and where it is heading | planned (dependencies met: Slices 68 and 69 built) | | | [71](docs/plan/slices/71-week-forecast.md) |
| 72 | The optimiser's suggestions on the Consumption page, with their effect on the week | planned (Slices 69 and 70 built; still needs Slice 71) | | | [72](docs/plan/slices/72-suggestions-in-the-page.md) |
| 73 | Slice 59 check-pass follow-ups | planned | | | [73](docs/plan/slices/73-slice-59-check-pass-follow-ups.md) |

Notes:

- [Feedback loop 2026-11-19 night 0734](docs/plan/notes/2026-11-19-0734-feedback-loop.md): what the audit of the eleventh night found.
- [Feedback loop 2026-11-19 night 0554](docs/plan/notes/2026-11-19-0554-feedback-loop.md): what the audit of the tenth night found.
- [Feedback loop 2026-11-19 night 0441](docs/plan/notes/2026-11-19-0441-feedback-loop.md): what the audit of the ninth night found.
- [Feedback loop 2026-11-19 night 0243](docs/plan/notes/2026-11-19-0243-feedback-loop.md): what the audit of the eighth night found.
- [Feedback loop 2026-11-18 night 1602](docs/plan/notes/2026-11-18-1602-feedback-loop.md): what the audit of the seventh night found.

- [Feedback loop 2026-11-17 night 2023](docs/plan/notes/2026-11-17-2023-feedback-loop.md): what the audit of the sixth night found.
- [Feedback loop 2026-11-17 night 1826](docs/plan/notes/2026-11-17-1826-feedback-loop.md): what the audit of the fifth night found.
- [Feedback loop 2026-11-25-1729](docs/plan/notes/2026-11-25-1729-feedback-loop.md): what the audit of night 2026-11-25-1729 found (Slices 64, 65 planned).
- [Feedback loop 2026-11-17 evening](docs/plan/notes/2026-11-17-1657-feedback-loop.md): what the audit of the fourth night found.
- [Feedback loop 2026-11-17](docs/plan/notes/2026-11-17-1216-feedback-loop.md): what the audit of the third night found.
- [Finished slices](docs/plan/notes/slices-done.md): rows of built slices.
- [Review findings kept as they are](docs/plan/notes/2026-11-26-kept-review-findings.md): findings that match a rule or a decision (moved from Outstanding work, 2026-11-26).
- [Feedback loop 2026-11-15](docs/plan/notes/2026-11-15-1406-feedback-loop.md): what the end-of-run audit found.
- [Design brief 2026-11-17](docs/plan/notes/2026-11-17-design-brief.md): the page redesign for Slices 13 to 15, for Claude Design.
- [Finished batches](docs/plan/notes/2026-11-17-finished-batches.md): order and deploy notes of Slices 8 to 11 and 13 to 16; all are built.
- [Feedback loop 2026-11-16](docs/plan/notes/2026-11-16-1402-feedback-loop.md): what the audit of the second night found.
- Slices 1 to 7 are built and merged and deployed; 1 is verified, 5 works in claude.ai (owner, 2026-11-16; the phone check is open), and the open checks of the rest are in `docs/plan/unverified.md` (2026-11-16).

## Decisions (from the phone scope, approved 2026-11-15)

- Separate public repo with its own MCP server; the owner's agent-config repo gets only a thin
  client (CLI, hook scripts, a skill, settings).
- Public code, private data: items live in the owner's D1 behind auth; types, colours and
  projects come from config.
- Data source is repo docs plus live events. Docs give state; agents and hooks push only live
  events (started, blocked, needs you, done).
- Build, not buy (Vikunja is the fallback if this is killed).
- Doc sync runs after every unattended agent run and whenever plan docs are mirrored; a scheduled
  sync only if repos go stale in practice.
- No notifications in v1.
- Item types (answered at the desk, 2026-11-15): **slice** = a planned slice; **waiting_for_me**
  = a step only the owner can do; **bug** = something broken in a released app (from crash logs
  or a device run); **problem** = something blocking a wave or session (failed CI, stuck agent,
  a fix that failed twice); **unplanned** = new work found during a run that has no slice yet.
  Review findings are not shown; feedback-loop items become unplanned.
- Stack: TypeScript Cloudflare Worker + D1, board UI in React served as the Worker's static
  assets. No Dockerfile or GHCR image: a Worker deploys through Cloudflare Workers Builds on
  merge to `main`, which also spends no GitHub Actions minutes.

## Outstanding work

- **Not yet tried on a device:** 109 checks across 53 slices, in [docs/plan/unverified.md](docs/plan/unverified.md).
- Slices 1 to 57 are built and live (migrations 0001 to 0012; `wrangler d1 migrations list DB --remote` read 2026-11-26 21:41Z: "No migrations to apply"). Slice 67 is built and live (PRs #231 and #232, Workers Builds success 2026-11-27 01:17Z and 02:14Z; `fitFrom` 2026-11-19 in the `BOARD_CONFIG` secret); its live page check is open. Slices 58, 61, 63, 66, 68 and 59 merged on 2026-12-02 (PRs #238, #235, #237, #236, #242, #243), waiting for the night's batched release; 62, 64, 65 and 73 are planned follow-up slices; 71 and 72 are planned (71's dependencies are met). Slices 60, 70 and 69 merged on 2026-12-02 (PRs #247, #248, #246), waiting for the batched release.
- **Follow-ups open in built slices (2026-12-02):** Slice 60 (the follow-ups listed in its slice file: five check items and the client-text note); Slice 69 (four items from `pr-246-check-2-medium`: archived finding order, reopened "Applied by" line, tiny before-window, repeat-report lookup); Slice 70 (two items from `pr-248-check-2-medium`: the archived-finding test pin and the fan-out spread). Each list is in its slice file's *Follow-ups* or *From review*. Slices 56 and 57 went live with the night 2026-11-25-1729 release (deploy hook 2026-11-26T02:37:56Z; deployments 02:39Z and 02:44Z; later deployments 05:58Z and 10:04Z; no `src`, `web`, `migrations` or `config` change on origin/main since 02:45Z). The release is closed out: `batch-release.json` has no `workerNotDeployed` or `workerHook` key, so `worker-deployed` has nothing to clear and need not be run.
- Live checks due for Slices 56 and 57 stay in docs/plan/unverified.md: Slice 56 `[chrome]` budget breach line (needs a budgets entry in the private config; no Chrome domain in `.claude/live-checks.local.json`); Slice 57 first dry-run report (read 2026-11-26 21:41Z: `list_open` shows no `optimiser-report-*` card; the plugin cache now holds 7318d16e2360 with `scripts/optimiser/`, but no run has reported).
- Slice 29 low follow-ups still present (reread 2026-11-26): the 3 s resume window `RESUME_SLACK_MS` (`background-agents.mjs`), `currentAgents` delete side effect (`session-done.mjs:105`), writeJson temp file left on kill, held goal with no SubagentStop. Fixed since: leaked `.stopped/` folders (`removeStoppedFolder` on goal expiry), `takeActiveSlot` gone. All low, none built.
- Slice 44 low follow-up left: board-address links are built twice (`addressLinks`, `stepUrls`) and hidden only by `dedupeLinks` (`web/src/SessionCards.tsx:59-87`). The `Slice N:` double prefix and the `actionBar` bold/link split are built (`plugin/scripts/sync-docs.mjs` `ownerTitleFields`, `spanEnd`).
- **Ideas to check (owner, 2026-11-18), from the survey of similar tools:** (1) Claude Code's OpenTelemetry metrics as a usage source, (2) a board answer that goes back to the waiting agent (needs the owner's yes: read-mostly rule), (3) Backlog.md folders as a second plan format for `sync_snapshot`. None is a slice yet ([note](docs/plan/notes/2026-11-18-similar-tools.md)).
- **Flaky hook test (night 2026-12-02-0136, wave 1):** `plugin/scripts/hooks/hooks.test.mjs` failed at :539 twice and :525 once under parallel load; each passed 140/140 alone. Likely cause (not proven): the hook's short fail-open timeout ends the call before the fake board's handler writes. No slice yet.
- **sync-docs read misses (same night):** `sync-docs` sometimes printed "could not read docs/plan/slices/<n>-*.md, nothing sent", a different file each time, and sent on a rerun (fails open). Likely a git read timeout under load; not proven. No slice yet.

**Watch (checked by plan-cleanup):**

- Slice 55: read `process_stats` (MCP tool on /mcp, last 30 days) once the owner's skills send process keys; expect review and implement keys with a `process_source` other than `derived`. Read 2026-11-26 21:41Z: 189 keys, all `process_source: derived`; the plugin pass-through is built (ClaudeSkills Slice 34, commit 1258d51), the skills send no keys yet. The two Slice 55 live checks in `unverified.md` settle then.
- Slice 57: first weekly optimiser dry-run report on the board (key `<project>/optimiser-report-<ISO week>`; read with `list_open` or `get_item`; none exists as of 2026-11-26 21:41Z). After 4 weeks of reports the owner reads them; then a new slice turns `--file-findings` on by default (Slice 57 Decision 11).

## Risks / kill criteria

- Live events and doc sync disagree often (duplicate or ghost tiles) and keys can't be made
  stable: kill the live-event path, keep doc sync only.
- The reporter adds noticeable time or failures to waves: it fails open, or it is removed.
- Scope creep into a PM tool: the board is read-mostly; edits stay in repos.
- Open-source upkeep: public but unsupported.
- Internet exposure: tokens on the API and MCP, Cloudflare Access on the UI, read-only tokens
  for anything shared.
- Repos with neither agent runs nor doc mirroring go stale: add a scheduled sync only then.

## Out of Scope

- Editing, assigning or planning work from the board; sprints, estimates, anything a PM tool does.
- Work for the owner's employer.
- Notifications in v1.
- Usage (Slices 8 and 9): cost in money, stopping or slowing agents from the board when the cap
  is close, and filling in weeks from before the first report.
- Spin-offs for later: ntfy push for new waiting_for_me items (check pricing first), a daily
  overnight digest, a read-only share link per project, the board as the cloud-offload "done"
  signal instead of polling `gh pr checks`, a summary in `_STATUS.md`, a scheduled doc sync.
- Process optimiser (Slices 52 to 57, owner 2026-11-22): the board never edits a skill or repo (it flags; gates live in
  the skills); OpenTelemetry ingest, step times for cloud sessions, a monthly cost-of-a-slice trend and aggregates kept
  past 180 days are later spin-offs.
