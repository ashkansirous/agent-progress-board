### Slice 87 — an owner's answer in chat closes its Needs-you card at the source

*Built, merged as PR #308 (85144f4).*

**Touches:** `plugin/scripts/hooks/owner-cards.mjs` (new), `plugin/scripts/hooks/owner-cards.test.mjs` (new), `plugin/hooks/hooks.json`, `plugin/skills/agent-board/SKILL.md`, `plugin/.claude-plugin/plugin.json`, `test/pluginRules.test.ts`, `docs/plan/slices/87-owner-answer-closes-card.md`

## Why

The owner answers a Needs-you card in chat ("I already did the reload", "the billing step is cancelled"). The agent
moves on, but the card stays open, because nothing writes the answer back to the line the card comes from (an
`[owner] **You:**` line in a repo's `docs/plan/unverified.md`, or the agent's own `needs_you`), and the doc sync only
runs at the next session start (at most hourly) or at night. Found 2026-12-08 in one project: 18 cards needed
the owner, several already answered or cancelled. Grounding (2026-12-08): the owner's global rules say only "a user's answer
to a human step is written down the same turn"; no rule names the source line or the card; no UserPromptSubmit hook
looks at open cards; the board has no answer path.

## Decisions (owner, RefineScope 2026-12-08)

1. When the owner answers in chat ("I did X", "the answer is Y"), the agent closes the card on the board at once and,
   in the same turn, marks the source line done with the owner's words and the date. That plan edit is text only and
   merges as a docs change with no review.
2. A hook on each owner message shows the agent the short list of the owner's open Needs-you cards for this project,
   so it can see that the message answers one.
3. The board stays one-way (the owner said it is not two-way communication yet, so they should not report anything
   on the board): no Done button, no reply box, nothing the owner does on the board.
4. The next step an answer unblocks is **always** done by the agent that recorded the answer, in the same turn
   (the owner insisted it is always the agent's job, never a person's), never queued for a night run. Rules that need the owner's own ask (store
   submissions, pushes to main) still hold: the agent then asks for exactly that in the same reply.

Desk decisions (decided by the planning session, 2026-12-08):

- A grouped card (one card per slice with several owner lines, built in the plugin's `sync-docs.mjs`) is closed with
  `mark_done` only when every line on it is answered. Otherwise the agent edits the answered line, merges, and runs the
  repo's doc sync (`board.mjs sync-docs`, or the plugin's `sync-docs.mjs`) so the card's list shrinks; a `mark_done`
  would hide the open lines, since a live status newer than the docs survives the sync (`src/domain/docSync.ts`,
  `statusAfterSync`).
- The rule lives in the plugin (its skill and the hook's own text), not in the owner's global rules file: that file is over its
  size budget, and the plugin reaches every repo that reports to the board.
- The hook fails open like every reporter: a 1.5-second network cap, no output on any error, a per-session cache so a
  chat of many messages reads the board at most every 2 minutes (a failed read is not retried for 1 minute).

Premise check (claude-code-guide, 2026-12-08, code.claude.com/docs/en/hooks.md): a UserPromptSubmit hook's plain
stdout on exit 0 is added to Claude's context; output is capped at 10,000 characters; the default timeout for this
event is 30 s; stdin carries `session_id`, `cwd`, `prompt`; plugin hooks load in `claude -p` (not with `--bare`).

## Work

- [x] 1. **`owner-cards.mjs` UserPromptSubmit hook.** Works out the project the way the reporters do, reads the open
  items waiting on the owner for that project (`list_open`, through the same client and token the reporters use),
  and prints at most 12 of them, one line each: key, title, and the source when the item has one. Under the list,
  the rule in four lines (decisions 1, 2 and 4 and the grouped-card desk decision). Prints nothing when there are
  none, in an orchestrator session, or on any error. Cache in the hook state folder, 10 minutes per session and
  project. Registered in `plugin/hooks/hooks.json` with `"timeout": 5`.
- [x] 2. **Skill text.** `plugin/skills/agent-board/SKILL.md` gets a short *When the owner answers* section, outside the BEGIN/END RULES markers (those mirror `src/mcp/instructions.ts`), with the
  same rule, the grouped-card case, and "the board stays one-way: never ask the owner to act on the board".
- [x] 3. **Tests.** `owner-cards.test.mjs`: list printed, empty list prints nothing, network error prints nothing,
  cache hit makes no call, the 12-line cap, orchestrator session prints nothing. `test/pluginRules.test.ts` checks the
  skill section exists. No plugin version bump (root `CLAUDE.md`: `plugin/` holds no version).

## Verification

- `npm test` (plugin and Worker suites) green.
- Live: in a session of a project with open owner cards, send a message; the hook's list shows the open owner cards that `list_open`
  returns for that project (same keys, same count).
