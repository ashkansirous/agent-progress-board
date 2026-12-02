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
| 75 | Review follow-ups still open in Slices 29, 44, 60, 65, 69, 70 | planned | | | [75](docs/plan/slices/75-review-follow-ups-29-44-60-65-69-70.md) |
| 76 | Steady plugin tests and sync-docs reads under load | planned | | | [76](docs/plan/slices/76-steady-plugin-tests-and-sync-docs-reads.md) |

Notes:

- [Feedback loop 2026-11-19 night 0734](docs/plan/notes/2026-11-19-0734-feedback-loop.md): what the audit of the eleventh night found.
- [Feedback loop 2026-11-19 night 0554](docs/plan/notes/2026-11-19-0554-feedback-loop.md): what the audit of the tenth night found.
- [Feedback loop 2026-11-19 night 0441](docs/plan/notes/2026-11-19-0441-feedback-loop.md): what the audit of the ninth night found.
- [Feedback loop 2026-11-19 night 0243](docs/plan/notes/2026-11-19-0243-feedback-loop.md): what the audit of the eighth night found.
- [Feedback loop 2026-11-18 night 1602](docs/plan/notes/2026-11-18-1602-feedback-loop.md): what the audit of the seventh night found.

- [Feedback loop 2026-12-02-0136](docs/plan/notes/2026-12-02-0136-feedback-loop.md): what the audit of night 2026-12-02-0136 found (ClaudeSkills Slice 47 planned).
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

- **Not yet tried on a device:** 116 checks across 59 slices, in [docs/plan/unverified.md](docs/plan/unverified.md).
- Live state (read 2026-12-02 after 13:55Z): Slices 1 to 74 are built and live. The end-of-run batched release of 83f2780 called the deploy hook at 13:53:51Z; `wrangler deployments list` shows deployment 517c58cd at 13:55:10Z (after the hook); `wrangler d1 migrations list DB --remote` reads "No migrations to apply" (0001 to 0015 applied, 0015 is Slice 74's `usage_samples.label`). That includes Slices 62, 72, 73 and 74, which merged after the 08:12Z deployment (ee2c494a, carrying 58 to 71). Slice 67's `fitFrom` is in the `BOARD_CONFIG` secret. The plugin changes (Slices 59, 60, 64, 65, 70, 74's `usage-tick.mjs`) reach a machine only by a plugin update; the installed plugin was e382fe9 on 2026-12-02 03:55Z. Slice 55 is verified. Live checks stay in unverified.md.
- Review follow-ups (Slices 29, 44, 60, 65, 69, 70): nine low items collected in [Slice 75](docs/plan/slices/75-review-follow-ups-29-44-60-65-69-70.md) (re-read 2026-12-02). Not in it: Slice 65 6a (needs owner's page design: show a mark when step runs older than the newest 1000 are cut) and 6c (stealIfStale race, needs a lock primitive).
- **Ideas from the 2026-11-18 survey, none built, no slice** ([note](docs/plan/notes/2026-11-18-similar-tools.md)): (1) Claude Code OpenTelemetry metrics as a usage source (not built; needs a check that the Worker can take OTLP and keep the per-model split); (2) a board answer that goes back to the waiting agent: OWNER DECISION, needs the owner's yes because it breaks the read-mostly rule in CLAUDE.md; no slice until then; (3) Backlog.md folders as a second `sync_snapshot` plan format (not built).
- **Flaky plugin tests and sync-docs read misses:** three timeouts fire under host load (CLI git slug 2 s with no override, hook test 2 s, sync-docs git read); [Slice 76](docs/plan/slices/76-steady-plugin-tests-and-sync-docs-reads.md) "Steady plugin tests and sync-docs reads under load" is planned. Slice 74's file holds no flaky line, so nothing to move out of it.

**Watch (checked by plan-cleanup):**

- Watch (checked by plan-cleanup), Slice 57: read 2026-12-02 by the cleanup coordinator: `get_item agent-progress-board/optimiser-report-2026-W49` returns "no item"; no report yet. Read: `list_open` with project `agent-progress-board` (or `get_item` on `agent-progress-board/optimiser-report-<ISO week>`, week 49 started 2026-11-30). When a card exists: tick the Slice 57 line in unverified.md; 4 weeks of reports later the owner reads them and a new slice turns `--file-findings` on (Slice 57 Decision 11).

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
