### Slice 64 — A permission-prompt card names the tool and command

*Planned 2026-11-26 by the feedback loop of night 2026-11-25-1729 (note `docs/plan/notes/2026-11-25-1729-feedback-loop.md`),
from Slice 27's two follow-ups that had no slice.*

**Product:** agent-progress-board.

*Plan-cleanup check 2026-11-26: keep open. Item 2 is already built on `origin/main` (ticked below). Item 3 is not this
slice's work (sync-docs, not the permission card) and moved to Slice 66. Item 1 is the slice's own work and is still
open: `cardText`/`toolText` in `plugin/scripts/hooks/waiting-card.mjs` already build "Allow <tool>: <command>?" when the
transcript tail holds a pending tool_use, yet the live card of 2026-11-26 said only "Claude needs your permission", so the
real payload and transcript must be recorded to see why the tool is missing.*

*Built (wave 2026-12-02), merged as PR #251 (08ec4eb), not yet verified live (item 1; item 2 was already built).*

**Decision (wave coordinator, 2026-12-02, night run):** no real payload can be recorded in a headless night session (it
has no permission prompts), so item 1 is built from Claude Code's documented Notification hook input (context7):
`message`, `notification_type`, `transcript_path`, and whatever else the docs list. The builder finds from the docs and
the code why the card can miss the tool (for example the pending tool_use not yet in the transcript tail when the hook
runs, or the tool named only in `message`) and makes `needs_you` name the tool and command from every source the docs
give (the message text first when it names the tool, then the transcript tail). The test fixture is a synthetic
payload shaped exactly as the docs show, marked so in the test. Recording one real payload stays the `[session]` live
check in `docs/plan/unverified.md` (Slice 27 block), not a build step.

Pending tool_use wins; the message's tool only when none is pending (coordinator, 2026-12-02, after review 2).

**Touches:** `plugin/scripts/` (the Notification hook and its transcript reader), `src/mcp/tools.ts` and `src/mcp/schemas.ts`
(`ask_human`), `src/mcp/instructions.ts` with the mirrored block in `plugin/skills/agent-board/SKILL.md`, their tests

## Why

The live check of 2026-11-26 failed: a real permission prompt opened a waiting card whose only text was "Claude needs
your permission", with no tool and no command (Slice 27 file, *Follow-up (not built, live check 2026-11-26: failed)*).
The owner cannot tell from the card what is being asked. Separately, `ask_human` cannot set `needs_you` (Slice 27 file,
*Follow-up (not built, feedback loop 2026-11-17-2023)*).

## Work

- [x] **1.** Find where the tool name and its command come from for a permission prompt (the Notification payload, or
  the transcript tail the hook reads with `readTail`, 128 KB). Record one real Notification payload as a test fixture
  (no owner data in it) and make the card's `needs_you` name the tool and its command (cut to the field limit).
- [x] **2.** (Done, checked 2026-11-26: `askHumanShape` in `src/mcp/schemas.ts` has `needs_you` and `links`; the
  `ask_human` description and `src/mcp/instructions.ts` line 31 say so; `test/mcp.test.ts` calls it with `needs_you`.)
  `ask_human` takes `needs_you` and `links` like `report_progress`, or its description tells the client to use
  `report_progress` for a question; the rules text in `src/mcp/instructions.ts` and the SKILL.md copy say which.

- [moved 2026-11-26 to Slice 66, "An empty status table must not close doc-synced items"; still true on
  `origin/main`: `sync-docs.mjs` line ~946 sends an empty snapshot when the table is header-only] **3.** (Feedback loop pass 2.) When plan.md's status table has no open rows (the last row moved to
  `docs/plan/notes/slices-done.md`), `plugin/scripts/sync-docs.mjs` sends an empty snapshot and closes the project's
  doc-synced items (night 2026-11-25-1729: closed 73, created 72, then closed 84 / created 71 earlier). An empty table
  with slice files present must not close them; read what was closed with `list_synced` first. Test: an empty table
  closes nothing.

## Verify

- A plugin test replays the recorded payload and the card's `needs_you` names the tool and the command.
- An MCP test asks through `ask_human` and the card shows the question.
- Live (`[session]` in `docs/plan/unverified.md`): after the plugin update reaches the installed copy, a real permission
  prompt's card names the tool.

#### From review

- Skipped #5 (`reviews/pr-251-high.md`): "The retry gives no trace in production." - a hook's stderr never reaches the owner outside debug, and the `[session]` live check is what explains a live miss.
- Skipped #3 (`reviews/pr-251-medium.md`): "plugin/scripts/hooks/session-waiting.mjs:87, nit." - the retry is what brings the command when the message names only the tool, so it must run then too.
- Skipped #4 (`reviews/pr-251-medium.md`): "plugin/scripts/hooks/waiting-card.mjs:394, nit." - style only, and the line is rewritten by the pending-wins design.
- Skipped #5 (`reviews/pr-251-medium.md`): "plugin/scripts/hooks/waiting-card.mjs:366, nit." - the real wording is the `[session]` live check in `docs/plan/unverified.md`, which code cannot verify.
- Applied: `reviews/pr-251-high.md` #1-4; `reviews/pr-251-medium.md` #1-2. In short: trailing punctuation trimmed from the message tool, the pending transcript tool wins on a name mismatch (Agent/Task, MCP server names), only tool-shaped names are taken from the message, the retry does not run without a `transcript_path` and has tests.
- Check pass (`reviews/pr-251-check-medium.md`, findings 1-3 read, all nits, none blocking), follow-ups not built:
  - "Retry loop sleeps 3 x 150 ms with a sync transcript read each time, no overall deadline" (`session-waiting.mjs:92`): one total deadline, skip the wait when the message already names a tool-shaped tool.
  - "MESSAGE_TOOL matches only" the wording "permission to use <Tool>" (`waiting-card.mjs:369`): loosen to use, run, call or execute; keep the live check.
  - "TOOL_NAME_SHAPE accepts any capitalised word" (`waiting-card.mjs:382`): "permission to use Claude in Chrome" gives "Allow Claude?"; check against known tool names or a stricter shape.

#### Changed while building

- No real payload could be recorded in a headless night run, so the tool name comes from the documented Notification `message` ("permission to use <Tool>") when the transcript has no pending tool_use; a pending tool_use (no user entry after it) always wins with its command. `messageTool` and `permissionTool` in `plugin/scripts/hooks/waiting-card.mjs`. `session-waiting.mjs` re-reads the transcript tail up to 3 times, 150 ms apart (`toolRetryMs` seam), only when `transcript_path` exists. Tests use synthetic payloads, marked so, in `waiting-card.test.mjs`.

#### For CLAUDE.md (lifted 2026-12-02)

- The permission card's tool comes only from `permissionTool` in `plugin/scripts/hooks/waiting-card.mjs`: a pending tool_use wins with its command; the message's tool is used only when none is pending (Slice 64: docs/plan/slices/64-permission-card-names-tool.md).

#### Not yet verified

- [session] A real permission prompt's card names the tool and command after the plugin update reaches the installed copy; record one real payload then (the same check sits in the Slice 27 block of `docs/plan/unverified.md`).
