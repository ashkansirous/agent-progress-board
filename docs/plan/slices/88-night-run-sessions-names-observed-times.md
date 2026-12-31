### Slice 88 — a night run shows every running session, with slice names and times the hooks saw

*Planned 2026-12-09.*

**Touches:** `plugin/scripts/report-progress.mjs`, `plugin/scripts/report-progress.test.mjs`, `plugin/scripts/usage-tick.mjs`, `plugin/hooks/hooks.json`, `plugin/scripts/hooks/work-steps.mjs` (new), `plugin/scripts/hooks/work-steps.test.mjs` (new), `plugin/scripts/hooks/goal-reminder.mjs`, `plugin/scripts/hooks/session-done.mjs`, `plugin/scripts/hooks/background-agents.mjs`, `plugin/scripts/hooks/hooks.test.mjs`, `plugin/skills/agent-board/SKILL.md`, `plugin/CLAUDE.md`, `plugin/.claude-plugin/plugin.json`, `src/domain/item.ts`, `src/domain/upsert.ts`, `src/domain/stepTypes.ts`, `src/domain/steps.ts`, `src/domain/boardGroups.ts`, `src/domain/docSync.ts`, `src/application/board.ts`, `src/infrastructure/d1Repository.ts`, `src/api/boardDto.ts`, `src/mcp/schemas.ts`, `src/mcp/instructions.ts`, `src/mcp/tools.ts`, `migrations/*`, `web/src/ActiveCard.tsx`, `web/src/ActivePage.tsx`, `web/src/active.css`, `web/src/stepsView.tsx`, `web/src/stepsText.ts`, `web/src/strings.ts`, `web/src/cards.ts`, `web/src/model.ts`, `test/pluginRules.test.ts`, `test/upsert.test.ts`, `e2e/active.spec.ts`, `e2e/activeFixture.ts`, `CLAUDE.md`, `docs/plan/slices/88-night-run-sessions-names-observed-times.md`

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

Read 2026-12-23 (design refresh): items store no account (only usage samples and cap readings do), and
`plugin/scripts/report-progress.mjs` sends none. The plugin already has the `account` option and
`accountOf` in `plugin/scripts/usage-tick.mjs` turns it into a label.

Changed by [Slice 99](99-usage-from-own-session.md) (merged 2026-12-31): `plugin/hooks/hooks.json` now has a SessionEnd hook (`usage-tick.mjs`), so item 5 adds to that entry, and Slice 99's item 1 records what SessionStart and SessionEnd send in `claude -p` (one run; item 1 here still has the Skill and Agent tool inputs to read).

## Decisions (owner, RefineScope 2026-12-09: "agree with all")

1. Every session that is running now is lit as Running inside the night card, and clicking a row opens that
   session's own card with its steps. Slice cards also stay in Active work as today.
2. The tidy-up, plan cleanup and feedback loop sessions each get their own card, opened from their row.
3. Planned work always reads "Slice N: <title>", on the night row and at the top of the slice card. Work with no
   slice says what it is in plain words ("Plan tidy-up 1"). The night card's type reads "Night run", not "Unplanned".
   (For the top of the slice card, the mock of 2026-12-23 supersedes this: the number is the card's kind label
   "Slice N" above the title. The night rows keep "Slice N: <title>".)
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
7. [ ] **Page: the night card**, as in *Design*. One card above the task cards: the meta line, the heading "Night
   run · started …", the count line, then one row per slice or tidy-up session in one of four states (running, done,
   parked, next). Every active row is lit with a turning ring and shows the linked card's current active step and
   its time; a row with `card` is a link to that card; on a row that is not blocked the step's note is the small
   mark ("try 2"); on a blocked row the note is the parked reason. The type label reads "Night run".
8. [ ] **Page: the slice number on the card.** `ActiveCard` and the drawer show the kind label "Slice N" (the
   number from `splitSliceTitle` or the slice key) in place of the bare type, and "Task" for work with no slice; the
   title stays as stored.
9. [ ] **Docs.** `plugin/skills/agent-board/SKILL.md` and `plugin/CLAUDE.md`: the two variables, the `Board step:`
   line, what the hooks now record, and that a late report can no longer change those times. Root `CLAUDE.md`: the
   one-copy rules added here. Plugin version bumped.
10. [ ] **A card carries its account.** `report_progress` takes an optional `account` (the schema already used by
    the usage tools: a short label, never an email or id); it is stored on the item (a migration), the newest report
    that names one wins, and the board data returns it. `report-progress.mjs` and the card hooks send
    `accountOf()` with every card report, and `goal-reminder.mjs` sends it once when it binds a card that the
    session reported straight over MCP. A report without a label changes nothing. Tests for the upsert and the
    plugin.
11. [ ] **Page: the account chip.** Active work task cards and the night card show "account <label>" in the meta
    line; no chip for an item with none.

## Verification

- `npm run lint`, `npm run typecheck`, `npm test` and `npm run test:e2e` green, with the new reporter, hook and
  page tests (the four night row states, the counts line, the row link, the kind label and the account chip).
- After the pipeline's deploy, a real session started with `AGENT_BOARD_CARD` set to a made-up task key that calls
  one skill and one agent: `get_item` shows the card and both rows with `started_source` and `done_source`
  `observed` and different times, and the card's account. Record the sources and durations here (no item text).
- Three single-step reports with three step ids against that card: `get_item` shows three active steps; the page
  shows "3 running" and each row opens its card.

## Not in this slice

The night driver and the briefs that send these reports live in the owner's config repo, planned there as its own
slice, which starts after this one is live.

#### Design (Active mocks: `Active.dc.html`, `ActiveDark.dc.html`, `ActivePhone.dc.html`, added 2026-12-23)

Three frames (desktop light, desktop dark, phone 412). Lines from the sections table in `docs/design/README.md` (the same in all three): h1 32, Night run 41, task card h2 57, checks 98. No palette key is added. Names and times in the mock are made up.

- **Night card (item 7).** `card` with 1px `hairline`, radius 14px, padding 16px 18px, gap 10px. Meta line 12px `muted`, gap 6px 8px: project (600, `text`), "Night run" (700, upper case, letter spacing 0.05em, `sliceFg`), chips for environment and "account default" (padding 1px 8px, radius 6px, `chipBg`/`sub`), "last activity 1 min ago" at the right. h2 18px/700 "Night run · started Tue 22 Dec, 23:30" (from the card's `created_at`). Count line 14px/600 `sliceFg` "3 running " then 400 `sub` "· 1 done · 1 parked · 1 next · tap a row to open its own card" (a count of 0 is left out).
- **Rows (item 7).** A list with a 1px `hairline` top border, padding top 8px, gap 2px. Each row a link, min height 48px, wrapping, gap 2px 10px, padding 6px 10px, radius 8px; title `flex: 1 1 200px`.
  - Running: `sliceBg`, an 18px ring (viewBox 28, radius 11, `sliceFg` 3px, dash 20 59, one turn in 1.4s, still under reduced motion), title 600, at the right 12px/600 `sliceFg` "Running · Build part B · 26 min" (no step: "Running · 4 min").
  - Mark: "try 2" 11px/700, padding 1px 7px, pill, `needBg`/`needFg`, beside the title.
  - Done: a 10px filled dot `doneFg`, title 400, "Done · 48 min · finished 02:10" `doneFg`.
  - Parked (a blocked step): a hollow ring `needFg`, "Parked · the review failed twice" `needFg`.
  - Next (a pending step): a hollow ring `muted`, "Next" `muted`.
- **Row names.** "Slice 9: Export to PDF", "Slice 14: Audio in every language", "Plan tidy-up 1".
- **Task card head (items 8, 11).** Meta line 12px: project, the kind label (700, upper case; "Slice 9" in `sliceFg`, "Task" in `muted`), chips for environment, model (JetBrains Mono 11px, padding 2px 8px) and "account default", "last activity …" at the right. h2 18px/700 is the title ("Implement Slice 9: export to PDF"). The agent chip the card has today is not drawn and stays.
- **Not changed here.** The step tree, progress line, bar and checks on the task cards are as built. The fourth tab is Slice 92's; sticky tabs and phone widths are Slice 95's.

New strings (English only): "Night run", "Night run · started {time}", "{n} running", "{n} done", "{n} parked", "{n} next", "tap a row to open its own card", "Running", "Done", "Parked", "Next", "finished {time}", "account {label}", "Task", "Slice {number}".

**Plan changed to match the mock (2026-12-23):** items 7 and 8 rewritten, items 10 and 11 added; see the list below.

## Changed 2026-12-23 (design refresh)

1. Decision 3 (kept, with a note). Old: "Planned work always reads "Slice N: <title>", on the night row and at the top of the slice card." New, added after it: "For the top of the slice card, the mock of 2026-12-23 supersedes this: the number is the card's kind label "Slice N" above the title. The night rows keep "Slice N: <title>"." Mock line: `kind: 'Slice 9'` with `title: 'Implement Slice 9: export to PDF'`.
2. Work item 7. Old: "**Page: the night card.** Type label "Night run"; every active row shows Running; a row with `card` is a link to that card and shows the linked card's current active step as a second line; the note ("try 2") shows as a small mark beside the label. Values from `docs/design/`." New: "**Page: the night card**, as in *Design*. One card above the task cards: the meta line, the heading "Night run · started …", the count line, then one row per slice or tidy-up session in one of four states (running, done, parked, next). Every active row is lit with a turning ring and shows the linked card's current active step and its time; a row with `card` is a link to that card; on a row that is not blocked the step's note is the small mark ("try 2"); on a blocked row the note is the parked reason. The type label reads "Night run"." Mock line: "Running · Build part B · 26 min" (at the right of the row, not a second line), "Done · 48 min · finished 02:10", "Parked · the review failed twice", "Next".
3. Work item 8. Old: "**Page: the slice number in the header.** `ActiveCard` and the drawer show "Slice N: <title>" for a slice card, using `splitSliceTitle`; no change for a title that already starts with "Slice N"." New: "**Page: the slice number on the card.** `ActiveCard` and the drawer show the kind label "Slice N" (the number from `splitSliceTitle` or the slice key) in place of the bare type, and "Task" for work with no slice; the title stays as stored." Mock line: as change 1.
4. Work item 10 (new). Old: none. New: "**A card carries its account.**" (the plugin sends the label, the server stores and returns it). Mock: `notes.activeNote` "Cards show which account they run on."
5. Work item 11 (new). Old: none. New: "**Page: the account chip.**" Mock line: "account {{ c.account }}".
6. Verification. Old: "`npm run lint`, `npm run typecheck`, `npm test` and `npm run test:e2e` green, with the new reporter, hook and page tests." New: the same plus "(the four night row states, the counts line, the row link, the kind label and the account chip)", and the live check also reads "the card's account".
7. Touches. Old: without the files below. New, added: `plugin/scripts/usage-tick.mjs`, `src/domain/upsert.ts`, `src/infrastructure/d1Repository.ts`, `src/api/boardDto.ts`, `web/src/ActivePage.tsx`, `web/src/active.css`, `test/upsert.test.ts`, `e2e/active.spec.ts`, `e2e/activeFixture.ts`.
8. Added to Why: the 2026-12-23 reading that items store no account. Added: the `#### Design` subsection. Old: none.
