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
| 101 | Every card is a task with one actor: bug slices come from the plan, owner steps close themselves | planned (new 2027-01-01, owner ask; parts A to E; part B starts after ClaudeSkills Slice 632 part B. The watcher there must stop sending a slice's problem card first.) | | | [slice](docs/plan/slices/101-every-card-is-a-task.md) |
| 100 | The usage-tick tests leave no folders in the temp folder | planned (new 2027-01-01) | | | [slice](docs/plan/slices/100-usage-tick-test-temp-folders.md) |
| 98 | Doc sync makes an owner card only when the owner can act now | built (merged #327; new 2026-12-27) | #327 | | [slice](docs/plan/slices/98-owner-card-only-when-actionable.md) |
| 97 | A refused question leaves the session's task status alone | planned (new 2026-12-26) | | | [slice](docs/plan/slices/97-refused-question-keeps-task-status.md) |
| 96 | A helper's rows survive other reports, and `--key` works outside a git repo | planned (new 2026-12-26) | | | [slice](docs/plan/slices/96-helper-rows-and-key.md) |
| 95 | Every page matches its phone artboard at 412 px, with the tabs sticky at the top | planned (new 2026-12-23, owner's design refresh) | | | [slice](docs/plan/slices/95-phone-at-412.md) |
| 94 | One subject, one item: a slice's problems show inside the slice | planned (new 2026-12-23, owner's design refresh) | | | [slice](docs/plan/slices/94-one-subject-one-item.md) |
| 93 | One Usage page: accounts, who used it, what to change, rates | planned (new 2026-12-23, owner's design refresh; parts A to G) | | | [slice](docs/plan/slices/93-one-usage-page.md) |
| 92 | A Measures page: the numbers a measuring script reported, per agent and per night run | planned (new 2026-12-23, owner ask; rewritten to its mock 2026-12-23; starts after the owner's measuring script exists) | | | [slice](docs/plan/slices/92-measures-page.md) |
| 91 | The sync adopts a session-made slice card whose slice is still open, so its parts and checks show | planned | | | [slice](docs/plan/slices/91-adopt-session-slice-cards.md) |
| 90 | The board holds no slice card the plan does not list as open | built (merged #317, server deployed; items 3 and 5 wait on the plugin update and a live read) | #317 | | [slice](docs/plan/slices/90-no-orphan-slice-cards.md) |
| 88 | A night run shows every running session, with slice names and times the hooks saw | planned | | | [slice](docs/plan/slices/88-night-run-sessions-names-observed-times.md) |

Finished rows are in [slices-done.md](docs/plan/notes/slices-done.md).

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
- [Feedback loop 2026-12-03-2331](docs/plan/notes/2026-12-03-2331-feedback-loop.md): what the audit of night 2026-12-03-2331 found (ClaudeSkills Slice 68 items 51-62).
- [Feedback loop 2026-12-03-2238](docs/plan/notes/2026-12-03-2238-feedback-loop.md): what the audit of night 2026-12-03-2238 found (Slice 85 planned; ClaudeSkills Slice 68 items 41-50).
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
- **Every card is a task with one actor (owner, 2027-01-01):** "everything in this board is basically a
  task! as such, someone will do it and then it should be done! that actor is eather me, or the ... agents!"
  and "bugs are simply slices that have different type, and implementation plan." A bug lives in the plan
  as a slice of type bug and its card comes from the plan sync; an owner step closes when a check sees it
  done, when the owner answers, or when the work that needed it is built
  ([Slice 101](docs/plan/slices/101-every-card-is-a-task.md)). This replaces the "bug" and "problem" lines
  of the item types above for new cards.

## Outstanding work

- **Not yet tried on a device:** 118 checks across 60 slices, in [docs/plan/unverified.md](docs/plan/unverified.md).
- Live state (read 2026-12-04 ~00:15Z): every slice through 85 is built and no planned row remains. origin/main head e17fce1 (2026-12-04T00:11Z, docs only); the end-of-run batched release reported { released: true, sha d56ab363407838fdcb0792171b0119e20bf07735, runs: [], errors: [] }, watch exit 0 (no runs). Worker: newest `npx wrangler deployments list` entry is version 0e437df5 at 2026-12-03T23:30:26Z; the last Worker-path commit (`workerPaths` in .claude/merge-gate.json) is 2b5b980 at 2026-12-03T20:44Z, so no Worker change waits. Plugin: installed agent-board plugin is 1a97a7d13937 (installed_plugins.json, lastUpdated 2026-12-03T18:39Z); last commit under plugin/ on origin/main is 884c8eb (Slice 85 tests, 2026-12-03T23:58Z) and 8 or more plugin commits (Slices 81, 83, 84, 85 and a cost-file fix) are newer than the installed one. Owner step, not done by the check (a running night's agents use those scripts): `claude plugin update agent-board@agent-progress-board`, then restart Claude Code. D1: not re-read (no migration newer than 0017). Live checks stay in unverified.md.
- **You:** decide Slice 65 6a: when a step's run is older than an item's newest 1000 step runs (`STEP_RUNS_FOR`, `src/infrastructure/d1Repository.ts`), should the page show a mark such as "older runs not shown"? It needs a reply field and a design in `docs/design/`. Until decided, behaviour stays (the step shows no cost). Owner design decision, no slice waits on it.
- **Ideas from the 2026-11-18 survey, still none built, no slice** ([note](docs/plan/notes/2026-11-18-similar-tools.md)), checked 2026-12-03 (re-checked 21:10Z, same result): (1) Claude Code OpenTelemetry metrics as a usage source: no OTLP code in src/plugin/web; only named as a later spin-off in the Slices 52-57 line; needs a check that the Worker can take OTLP and keep the per-model split. (2) A board answer that goes back to the waiting agent: OWNER DECISION still open (breaks the read-mostly rule in CLAUDE.md); no owner statement found; no slice until the owner says yes. (3) Backlog.md folders as a second `sync_snapshot` plan format: not built, no code.
- sync-docs: a slice with several owner lines loses its 'so that' outcome in the grouped card's `why` (check pass after PR #309, `plugin/scripts/sync-docs.mjs` around `ownerGroupFields`); a fix slice is still to be written.
- `archive_item` and `mark_done` read cards through the raw key, so the doc-sync child guard can miss children stored under another project spelling (pre-existing; reviews/canonical-projects-check3.md #7; Slice 89).
- Cloud sessions still download the older reporting scripts, pinned by commit in the installer repo; they keep working and move to [Slice 99](docs/plan/slices/99-usage-from-own-session.md)'s version when that pin and the repo hooks are raised together.
- `CLAUDE.md` is over its size budget (20,926 bytes of 20,000, read 2027-01-01; the doc-budget check fails on every docs PR until it is trimmed): move finished slices' one-copy lines out with the docs archive step. No slice yet.
- Small review findings: 7 lines across 1 slice, in [docs/plan/small-findings.md](docs/plan/small-findings.md).

**Watch (checked by plan-cleanup):**

- Watch (checked by plan-cleanup), Slice 57: read 2026-12-04 (coordinator board read ~00:17Z): `get_item agent-progress-board/optimiser-report-2026-W49` returned "no item" and `list_open` (project agent-progress-board) showed no optimiser card. ISO week 49 runs to 2026-12-06, so a card is not yet due even if scheduled. Cause: no weekly routine exists; the owner's skills repo (origin/main b617a7f, 2026-12-03) mentions the optimiser only in a planned item (routine still planned), and this repo's only cron is the 15-minute stale check. Read: `list_open` with project `agent-progress-board`, or `get_item agent-progress-board/optimiser-report-<ISO week>`. When a card exists: tick the Slice 57 line in unverified.md; 4 weeks of reports later the owner reads them and a new slice turns `--file-findings` on (Slice 57 Decision 11).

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
