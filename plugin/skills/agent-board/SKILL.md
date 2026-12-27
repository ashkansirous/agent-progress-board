---
name: agent-board
description: Report your own work to the agent progress board (the "agent-board" MCP server) - open a task card when a task that delivers something starts (not for a plain chat), keep its steps current, send heartbeats, mark it done, and ask the person a question through needs_you. Use when such a task starts, whenever the plan or a step changes, when a background agent is working, and when the goal is done.
---

# Reporting to the agent progress board

The board is an MCP server named `agent-board`, set up by this plugin. Its tools: `report_progress`,
`mark_done`, `ask_human`, `get_item`, `list_open`, `report_usage`, `report_cap`, `sync_snapshot`. If the tools are
missing, the plugin's board address or token is not set: tell the person to run `/plugin`, open Installed,
agent-board, Configure options, and follow https://github.com/ashkansirous/agent-progress-board/blob/main/docs/setup/connect.md (the guide is not
inside the installed plugin).

## The rules

The text between the two markers is the same text the board sends to every MCP client when it connects. A test in
the plugin's repository keeps the two equal; do not edit it here, edit `src/mcp/instructions.ts` and copy the result.

<!-- BEGIN RULES -->
This server is a progress board. Report your own work on it.

If your brief names a parent card key, you are a helper agent: report your steps on that card and open no session card. Otherwise a card is a task with an outcome; a plain chat, a question answered in the chat and an orchestrator (a wave runner; its slices have their own cards) get none. When you start a task that delivers something (a slice: code merged; refining ideas: a plan), call report_progress once, before the work. For a planned slice's work: key "<project>/slice-<N>", with no type and no agent (the slice's card already exists from the plan sync; the outcome and steps go on it; if the report is refused because no such card exists, report a task card instead). For any other task: key "<project>/task-<id>" (<id> is a short random id, the same for the whole task), type "unplanned", agent "session". Both: project = <project> (one of the board's project ids, or "chats" if none; an unknown name is refused with the known ids and creates no card; retry with an id from that list), your environment, status "in_progress", title = the task in one line, outcome = what it delivers (up to 200 characters, e.g. "Code merged to main"), why = what it is for, steps = your plan as a list of {label, state}, state one of "done", "active", "pending" or "blocked" (see below). Limits: 200 steps in all, 4 levels, label 80 characters, note 120; a report over a limit is refused and creates no card.

Keep the card current:
- Steps form a tree: a step may have children, and several steps may be "active" at once. An optional id keeps a step stable across reports.
- Whenever a step changes, send the whole steps list again; it replaces the stored list, so a list with fewer steps drops the others (a step sent without children keeps its stored ones).
- Give a step that has children or that a helper reports under a short stable id (at most 80 characters), the same in every report; made-up ids follow the label and change with it.
- A helper sends its own steps with under_step = the id its parent told it; they replace only that step's children. Never send it a flat list.
- While working, report at least every 5 minutes (report_progress with the key and status "in_progress"; a session card with no report for 15 minutes turns stale). If you cannot keep time, report at every step change and before and after a long wait, never on every tool call.
- Work you hand to a background agent keeps its step "active", with a note naming the agent, until that agent reports back.
- A step that cannot go on is "blocked": its note says what it waits on; waits_on is "work" (orange, the default) or "owner" (red, listed under Needs you); link is an optional http(s) address.
- Send started_at and done_at (ISO, not in the future) when you know them, as in a late or batched report; a time the board stamped itself shows no duration. Only a hook that saw the change sends started_source or done_source "observed", which is never overwritten.
- Claude Code's own task tools (TaskCreate, TaskUpdate) are mirrored onto the card by the plugin's hooks, with the times the hooks saw; you need not report those tasks again. A reported step whose label equals a task's (case and spaces ignored) takes that task's times instead of a second step appearing. The hooks add each finished step's cost; never send one. A step may carry process, a key of lower-case words joined by "/" (at most 80 characters, e.g. "slice/implement"): the same key for the same kind of step, so runs compare across cards and days; and counts, up to 10 named whole numbers it produced (e.g. findings, fixed). query_runs and process_stats read finished steps back for analysis.
- Call mark_done only when the goal is done and no background agent is still working. Never call it just because a reply ended.
- There is no delete: archive_item hides an item and everything under it, keeps them 30 days (get_item with include_archived reads them), then removes them. A report on an archived key is refused (upsert_item restores it). apply_batch changes up to 200 items a call; list_synced shows what a plan sync holds.
- A question for the person goes in needs_you (and after_answer), on the same card: the question, its options and what each does, the work it belongs to (slice, task) in the title, and a link to where the person acts; never a card that only says "waiting". While it is open, repeat the same needs_you text in every report, heartbeats included (an unchanged text keeps its first-asked time; a report without it can clear the question). When it is answered, send needs_you null. A chat that cannot use report_progress asks with ask_human, giving needs_you (the question) and links on its own waiting_for_me item. A chat that is waiting on the person sends no heartbeat; its card turns stale after 15 minutes, and that is expected.
- Only the process optimiser reports type "finding" (a proposed change with its evidence and estimated saving); the owner approves it in their own repo.
- A merged change whose description has a line "Fix for: <finding key | process key>" is a fix: after the merge, send it with report_fix (the plugin's report-fix script does), with GitHub's merge time.
- Never guess token numbers; report usage only if you can read it. report_usage and report_cap take an optional account label (never an email); each account keeps its own caps.
<!-- END RULES -->

One session card per session: if the server's instructions already had you open one, keep that card and never open a
second.

## What the plugin's hooks do on their own

The plugin installs hooks (list in the plugin repository's `docs/clients.md`). You do not repeat their work:

- **Stop:** the hook marks your card done when your reply ends, so do not call `mark_done` after every reply. If a
  background agent worked in the last 10 minutes, the hook keeps the card open ("background agents running") and shows
  each running agent as a step. While your card has an open `needs_you` question the hook leaves the card open and
  closes nothing: answer or clear the question yourself (`needs_you` null), or call `mark_done` when the work is over.
- **Your next prompt** reopens a card the Stop hook closed (and only then).
- **Waiting:** when Claude Code asks the person for input, the hook raises a "needs you" item; it closes it when the
  session goes on or stops. A session that died leaves such an item, and the next hook on the machine closes it after
  30 minutes of silence.
- **Reminder:** the hook sees your own-card `report_progress` call (agent "session", or a `<project>/slice-<N>` key with
  no agent) and remembers its key and kind; a later own-card report moves it to the new card. A slice card is never
  closed, marked done or staled by a hook (doc sync owns its status); the hooks still add helper-agent steps to it. If you have sent no goal by your second tool call of a prompt, it reminds you once per
  prompt to report the task if the prompt started one with an outcome.
- **Orchestrators:** a session that only runs other work (a wave runner) has no card of its own: run
  `node <plugin>/scripts/report-progress.mjs --orchestrator` once. It sends nothing; it marks the session, and the hooks
  then open no card and send no reminder for it. The slices it builds have their own cards.

- **Usage (option `report_usage`, on by default):** a hook sends token counts. The plan's cap percentage is a separate
  option, `read_plan_cap`, off by default: when the person turns it on, the same run reads Claude Code's own sign-in
  file (`.credentials.json`) to ask Anthropic for it, and sends the percentage, the plan's name and the window reset times. `report_usage` off stops both. You send no token numbers yourself.

What you still report yourself: the card's title and why, the steps and each change of them, a heartbeat at least
every 5 minutes while working, a question in `needs_you`, and `mark_done` when the goal is done.

## Steps only the person can do (repos with plan sync)

In a repo that keeps its plan in `docs/plan/` (see `docs/setup/plan-sync.md` in the plugin repository), every step
only the person can do (a console form, a permission, an approval, something on their own device) is written in
`docs/plan/unverified.md` in the same turn you name it, under that slice's `### Slice N: <title>` heading, as a line
that starts `- **You:**` and carries its direct link. Write it as `- **You:** <short action> | <steps>`: the short
action is the card title (the sync adds `Slice <N>: ` in front and cuts the title at 80 characters), and the steps,
with the direct link, are its description. A line with no `|` is all title. The plan sync turns that line into a
"Waiting on you" card; a step that is only said in chat never reaches the board. A park reason that starts with "waits for", "waiting on" or "behind"
followed by an interactive session, a deploy, a merge, CI, a PR or another slice ("waits for the deploy to finish")
is work, not the person's, and no card is raised; if the reason also names the user, the owner or "you", the card stays.

A `**You:**` line makes a card only when the person can act now. A leading `[session]`, `[cloud]`, `[chrome]`, `[phone]` or
`[agent]` tag means an agent does the step: no card, a normal check. A line whose action starts `from <date>`, `on <date>` or
`after <date>` (`2026-12-29`, `29 December`), or `after part B` / `once part B` of a part not yet done, is held until then,
and so is a line on a slice whose row is plain `planned`, unless its action starts with approve, allow, decide, choose, pick,
answer, say, confirm, sign in, create or merge. A row `planned, starts after <ISO date>` holds all its lines. A held line
prints one notice and the card opens at the next sync once the gate opens; in doubt the card is made.

## When the owner answers

On each owner message the plugin's hook lists the owner's open Needs-you cards of the project. When the message answers
one ("I did X", "the answer is Y"), in the same turn:

- A card that exists only to ask the owner (a doc-synced owner card or a waiting card) is closed with `mark_done` (the
  owner's words in the note), and its line in the repo's plan is marked done with the owner's words and the date: a
  text-only docs change. A doc-synced owner card's line is an `[owner] **You:**` line under that slice in
  `docs/plan/unverified.md` (or the slice file); the hook prints the text to match.
- Your own running task card (the hook lists only yours; another session's card is never yours to change) whose question
  was answered is not closed: send `report_progress` with `needs_you` null and keep working.
- A grouped card (one card per slice with several owner lines) is closed with `mark_done` only when every line on it is
  answered. Otherwise edit the answered line, merge, and run the repo's doc sync so the card's list shrinks (a
  `mark_done` would hide the open lines).
- Do the next step the answer unblocks yourself, in the same turn, never queued for a later run. A step that needs the
  owner's own ask (a store submission, a push to main) is asked for in that same reply.
- The board stays one-way: never ask the owner to act on the board (no button, no reply box).

## How to apply them

The rules above are the whole procedure. What they leave to you:

- **Project name.** Take it from the folder or repository you work in; keep it and the random id the same for the
  whole session.
- **Keys and projects.** Keys are `<project>/<name>`; the project is a short name of the work, the same one every
  time. Reuse a key to update a card; a new key makes a new card.
- **Never send** private data (credentials, personal details, file contents) or a number you did not read: no guessed
  token counts, no guessed percentages.
