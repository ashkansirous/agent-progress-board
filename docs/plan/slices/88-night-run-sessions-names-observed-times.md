### Slice 88 — a night run shows every running session, with slice names and times the hooks saw

*Planned 2026-12-09.*

**Touches:** `plugin/scripts/report-progress.mjs`, `plugin/scripts/report-progress.test.mjs`, `plugin/hooks/hooks.json`, `plugin/scripts/hooks/work-steps.mjs` (new), `plugin/scripts/hooks/work-steps.test.mjs` (new), `plugin/scripts/hooks/goal-reminder.mjs`, `plugin/scripts/hooks/session-done.mjs`, `plugin/scripts/hooks/background-agents.mjs`, `plugin/scripts/hooks/hooks.test.mjs`, `plugin/skills/agent-board/SKILL.md`, `plugin/CLAUDE.md`, `plugin/.claude-plugin/plugin.json`, `src/domain/item.ts`, `src/domain/stepTypes.ts`, `src/domain/steps.ts`, `src/domain/boardGroups.ts`, `src/domain/docSync.ts`, `src/application/board.ts`, `src/mcp/schemas.ts`, `src/mcp/instructions.ts`, `src/mcp/tools.ts`, `migrations/*`, `web/src/ActiveCard.tsx`, `web/src/stepsView.tsx`, `web/src/stepsText.ts`, `web/src/strings.ts`, `web/src/cards.ts`, `web/src/model.ts`, `test/pluginRules.test.ts`, `CLAUDE.md`, `docs/plan/slices/88-night-run-sessions-names-observed-times.md`

## Why

The owner looked at the board during a night run on 2026-12-09 and reported three things:

1. Three sessions were running at once (two slices on their second try and a plan tidy-up) but the night card
   showed one Running row, and none of the three had a card showing what it was doing.
2. Rows and headers did not name the work: night rows read only "Slice N" or "Cleanup 1"; a slice card's header
   showed its title but no slice number.
3. The times were not accurate.

Grounding, read 2026-12-09 from `origin/main` and the live board:

- `stepStates` in `plugin/scripts/report-progress.mjs` sets exactly one step active and marks every step before it
  done. A driver that re-sends its whole flat list per session event therefore lets the latest report win and ticks
  earlier parallel sessions done. The server and the page already allow several active steps (`web/src/stepsText.ts`
  shows "n running").
- The page has no idea of a night run (`groupBoard` in `src/domain/boardGroups.ts`); the night card is type
  `unplanned` and nothing links its rows to the slice cards.
- The Active card header (`web/src/ActiveCard.tsx`) shows project, type, parent text and the plain title.
  `splitSliceTitle` (`src/domain/docSync.ts`) knows the slice number but the header never shows it.
- A live slice card had all 14 steps with the same `started_at` and `done_at` to the millisecond, source `stamped`,
  because one late report arrived with no times. Another slice card went stale with no steps while its session ran.
- The plugin hooks nothing on the Skill tool, the Agent tool or SessionEnd (`plugin/hooks/hooks.json`). A subagent
  gets an `agent-<id>` row that is not tied to a step. A hook finds its card only through `<session_id>.goal.json`,
  written after the session's own first report (`goal-reminder.mjs`), so a headless session whose first report is
  late has no card to write to.
- An observed time is never replaced by a reported or stamped one (`betterTime`, `src/domain/steps.ts`).
- Claude Code hooks (docs check 2026-12-09, https://code.claude.com/docs/en/hooks.md): PreToolUse and PostToolUse can
  match the `Agent` tool (input has `prompt`, `description`, `subagent_type`) and the `Skill` tool; both carry
  `tool_use_id`; tool events inside a subagent carry `agent_id` and `agent_type`; SessionStart and SessionEnd exist;
  plugin hooks can run `"async": true`. **Not documented:** the name of the field that holds the skill's name, and
  whether hooks run in `claude -p` (nothing says they don't). Item 1 below reads both from a real run.

## Decisions (owner, RefineScope 2026-12-09: "agree with all")

1. Every session that is running now is lit as Running inside the night card, and clicking a row opens that
   session's own card with its steps. Slice cards also stay in Active work as today.
2. The tidy-up, plan cleanup and feedback loop sessions each get their own card, opened from their row.
3. Planned work always reads "Slice N: <title>", on the night row and at the top of the slice card. Work with no
   slice says what it is in plain words ("Plan tidy-up 1"). The night card's type reads "Night run", not "Unplanned".
4. One row per slice; a second try is a small "try 2" mark on that row.
5. Hooks record the times (owner, same day: use hooks when the agents use skills, so switching between kinds of
   work shows, and when an agent starts on something or finishes the slice).

Desk decisions (decided by the planning session, 2026-12-09):

- The reporter changes one step by id without re-sending the list, so parallel reporters cannot tick each other's
  rows. The change is applied on the server inside `saveStepsReport` (the one write path), never by a client-side
  read and write back. The old whole-list form stays for callers that use it.
- A step may carry `card`, the key of another item; the page makes the row a link to that card (`#/open/<key>`).
  `link` stays as it is (a web address on a blocked step).
- The try mark is the step's `note` ("try 2"); no new field.
- The night card is a new item type `night_run`, shown as "Night run" and grouped with Active work.
- A session is bound to its card at start by two environment variables the starter sets, `AGENT_BOARD_CARD` (the
  key) and `AGENT_BOARD_CARD_TITLE`; the SessionStart hook opens or refreshes that card and writes the same
  `<session_id>.goal.json` the hooks already read. Without the variables nothing changes.
- A subagent's brief line `Board step: <label>` names the step its start and stop belong to. A Skill call, and an
  Agent call with no such line, becomes a child row under the step that is active, labelled with the skill or agent
  name.
- Hook rows stay inside the rule that a hook report owns only its own rows (`hookStepsInput`, Slice 51): the new
  rows use the `agent-` prefix or a new prefix added to that one rule, never a second ownership rule.
- New hooks are `"async": true` with the 5 s timeout the others use: the board never blocks the work.

## Work

1. [ ] **Probe what the hooks receive.** In a throwaway `claude -p` run with the plugin on, log the raw input of
   PreToolUse and PostToolUse for one Skill call and one Agent call, and of SessionStart and SessionEnd. Record in
   this file: the field holding the skill name, whether `agent_id` is present inside a subagent, and that the hooks
   fired in `-p`. If the skill name is not in the input, read it from the transcript line named by `tool_use_id`
   and say so here.
2. [ ] **One step changed by id.** `report_progress` accepts a single-step change (id, state, note, times and
   sources) that leaves every other step as stored; `report-progress.mjs` gets `--step-id` for it. Several steps
   may be active. Tests: three ids started in turn stay active together; finishing the second leaves the first and
   third active; two changes racing on one card both land.
3. [ ] **A row names its card.** Step field `card` (an item key in the same project, validated like `parent_key`)
   stored and returned; CLI flag `--step-card`. `SERVER_INSTRUCTIONS` and the skill's mirrored rules say what it is
   for.
4. [ ] **Item type `night_run`.** Accepted by `report_progress` and `list_open`; grouped with Active work by
   `groupBoard`; a migration only if the items table constrains the type.
5. [ ] **Hooks: bind the card at session start.** SessionStart with `AGENT_BOARD_CARD` set: write the session's
   goal file, report the card `in_progress` (title from `AGENT_BOARD_CARD_TITLE` only when the card is new and not
   doc-synced), with `started_at` observed. SessionEnd: report the session's own active rows done, observed; it
   never marks a slice card done (`plugin/CLAUDE.md`).
6. [ ] **Hooks: skills and agents as they happen** (`work-steps.mjs`). PreToolUse on `Skill|Agent`: mark the step
   named by `Board step:` active, or add a child row under the active step, with `started_at` observed and an id
   made from `tool_use_id`. PostToolUse and PostToolUseFailure on the same matcher, and SubagentStop for a
   background agent: set it done, observed. The existing `agent-<id>` row and this row are one row, not two
   (`background-agents.mjs`). All sends go through `sendCardReport`; labels pass `maskSecrets`.
7. [ ] **Page: the night card.** Type label "Night run"; every active row shows Running; a row with `card` is a
   link to that card and shows the linked card's current active step as a second line; the note ("try 2") shows as
   a small mark beside the label. Values from `docs/design/`.
8. [ ] **Page: the slice number in the header.** `ActiveCard` and the drawer show "Slice N: <title>" for a slice
   card, using `splitSliceTitle`; no change for a title that already starts with "Slice N".
9. [ ] **Docs.** `plugin/skills/agent-board/SKILL.md` and `plugin/CLAUDE.md`: the two variables, the `Board step:`
   line, what the hooks now record, and that a late report can no longer change those times. Root `CLAUDE.md`: the
   one-copy rules added here. Plugin version bumped.

## Verification

- `npm run lint`, `npm run typecheck`, `npm test` and `npm run test:e2e` green, with the new reporter, hook and
  page tests.
- After the pipeline's deploy, a real session started with `AGENT_BOARD_CARD` set to a made-up task key that calls
  one skill and one agent: `get_item` shows the card and both rows with `started_source` and `done_source`
  `observed` and different times. Record the sources and durations here (no item text).
- Three single-step reports with three step ids against that card: `get_item` shows three active steps; the page
  shows "3 running" and each row opens its card.

## Not in this slice

The night driver and the briefs that send these reports live in the owner's config repo, planned there as its own
slice, which starts after this one is live.
