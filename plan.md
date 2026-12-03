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
| 83 | Plugin scripts end without process.exit after a fetch | planned (resume, do not rebuild: built and both reviews and fixes done on night 2026-12-03-2144; fix-round edits uncommitted in worktree `s83-no-exit-after-fetch`; next: run-checks, update-docs, merge) | #290 (draft) | | [83](docs/plan/slices/83-plugin-scripts-no-exit-after-fetch.md) |
| 84 | Step-cost lock: close the gap Slice 78 left (low) | planned | | | [84](docs/plan/slices/84-step-cost-lock-mutual-exclusion.md) |

Notes:

- [Feedback loop 2026-11-19 night 0734](docs/plan/notes/2026-11-19-0734-feedback-loop.md): what the audit of the eleventh night found.
- [Feedback loop 2026-11-19 night 0554](docs/plan/notes/2026-11-19-0554-feedback-loop.md): what the audit of the tenth night found.
- [Feedback loop 2026-11-19 night 0441](docs/plan/notes/2026-11-19-0441-feedback-loop.md): what the audit of the ninth night found.
- [Feedback loop 2026-11-19 night 0243](docs/plan/notes/2026-11-19-0243-feedback-loop.md): what the audit of the eighth night found.
- [Feedback loop 2026-11-18 night 1602](docs/plan/notes/2026-11-18-1602-feedback-loop.md): what the audit of the seventh night found.

- [Feedback loop 2026-12-02-0136](docs/plan/notes/2026-12-02-0136-feedback-loop.md): what the audit of night 2026-12-02-0136 found (ClaudeSkills Slice 47 planned).
- [Feedback loop 2026-12-03-1053](docs/plan/notes/2026-12-03-1053-feedback-loop.md): what the audit of night 2026-12-03-1053 (and the cut-short night 2026-12-02-0136) found.
- [Feedback loop 2026-12-03-1836](docs/plan/notes/2026-12-03-1836-feedback-loop.md): what the audit of night 2026-12-03-1836 found (ClaudeSkills Slice 68 items 9-25).
- [Feedback loop 2026-12-03-2033](docs/plan/notes/2026-12-03-2033-feedback-loop.md): what the audit of night 2026-12-03-2033 found (Slice 82; ClaudeSkills Slice 68 items 35-40).
- [Feedback loop 2026-12-03-2144](docs/plan/notes/2026-12-03-2144-feedback-loop.md): what the audit of night 2026-12-03-2144 found (Slice 83 resume state; Slice 84 planned).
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

- **Not yet tried on a device:** 114 checks across 59 slices, in [docs/plan/unverified.md](docs/plan/unverified.md).
- Live state (read 2026-12-03 ~21:50Z): Slices 1 to 82 are built (Slice 81, PR #287, plugin script only; Slice 82, PR #288, docs only); Slice 83 is planned (file docs/plan/slices/83-plugin-scripts-no-exit-after-fetch.md). The end-of-run batched release reported { released: true, sha 433b9d4e15fc4187207deab1ead4ac967839212d, runs: [], errors: [] }. Worker: `npx wrangler deployments list` newest is db970e88 at 2026-12-03T21:43:16Z (before it 21:26:12Z, after 20:57:26Z); `git diff --name-only ce21749 origin/main` shows no src/, web/ or migrations change since the Slice 80 deploy, so those later deployments are docs-push builds and no Worker change waits. Plugin: installed agent-board plugin is 1a97a7d13937 (installed_plugins.json, lastUpdated 2026-12-03T18:39Z); last commit under plugin/ on origin/main is d5d47f4 (Slice 81 script de7abf2; Slice 79 ef6f082, Slice 78 6749a47), so the machine lacks Slices 78, 79 and 81; run the plugin update (owner step, not done by the check). D1: not re-read (no migration newer than 0017). Live checks stay in unverified.md.
- Slice 83 resume (feedback loop 2026-12-03-2144): draft PR #290 holds the cloud build (head b49b331); both review passes and their fixes ran; the fix-round edits (slice file, `hooks.test.mjs`, `report-fix.test.mjs`, `usage-tick.test.mjs`) are uncommitted in worktree `s83-no-exit-after-fetch`; review files `slice-83-high.md` and `slice-83-medium.md` are kept. Next wave: commit and push those edits, run-checks, update-docs, ship-branch; do not rebuild or claim a second PR. Also for Slice 83: its new tests pass without the fix (fix agent: "fails without the fix: no"), so add a test that fails on the old code (a forced slow or aborted fetch) or record the review as the guard; delete the scratch files `tmp-out83.txt`, `l83.txt`, `t83.txt`, `ci83.txt` in the worktrees folder when it ships.
- **You:** decide Slice 65 6a: when a step's run is older than an item's newest 1000 step runs (`STEP_RUNS_FOR`, `src/infrastructure/d1Repository.ts`), should the page show a mark such as "older runs not shown"? It needs a reply field and a design in `docs/design/`. Until decided, behaviour stays (the step shows no cost). Owner design decision, no slice waits on it.
- **Ideas from the 2026-11-18 survey, still none built, no slice** ([note](docs/plan/notes/2026-11-18-similar-tools.md)), checked 2026-12-03 (re-checked 21:10Z, same result): (1) Claude Code OpenTelemetry metrics as a usage source: no OTLP code in src/plugin/web; only named as a later spin-off in the Slices 52-57 line; needs a check that the Worker can take OTLP and keep the per-model split. (2) A board answer that goes back to the waiting agent: OWNER DECISION still open (breaks the read-mostly rule in CLAUDE.md); no owner statement found; no slice until the owner says yes. (3) Backlog.md folders as a second `sync_snapshot` plan format: not built, no code.

**Watch (checked by plan-cleanup):**

- Watch (checked by plan-cleanup), Slice 57: read 2026-12-03 (coordinator ~19:25Z; this run's own board call was not possible: no board connection in the agent session; coordinator live read ~21:20Z; coordinator read 2026-12-03 22:18Z): `get_item agent-progress-board/optimiser-report-2026-W49` returned "no item" and `list_open` (project agent-progress-board) shows no optimiser card. Cause: nothing schedules the weekly run; no weekly routine exists in the owner's skills repo on origin/main (checked 2026-12-03), and this repo has no schedule for it. Not due until that routine is built or the owner runs the `process-optimiser` skill once. Read: `list_open` with project `agent-progress-board`, or `get_item agent-progress-board/optimiser-report-<ISO week>`. When a card exists: tick the Slice 57 line in unverified.md; 4 weeks of reports later the owner reads them and a new slice turns `--file-findings` on (Slice 57 Decision 11).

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
