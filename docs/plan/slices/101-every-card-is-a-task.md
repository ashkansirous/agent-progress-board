### Slice 101 — Every card is a task with one actor: bug slices come from the plan, owner steps close themselves

*Planned.*

**Untried:** what a plugin hook can read about its own installed copy (the folder name behind `CLAUDE_PLUGIN_ROOT`, and whether it changes after a plugin update and after `/reload-plugins`), and whether a SessionStart hook's `source` field arrives in a headless `claude -p` run

**Analytics:** none: the board has one user, its owner, and no analytics of its own; no product screen changes.

**Touches:** `plugin/scripts/sync-docs.mjs` (over 20 lines), `plugin/scripts/sync-docs.test.mjs` (over 20 lines), `plugin/scripts/hooks/owner-cards.mjs` (over 20 lines), `plugin/scripts/hooks/session-identity.mjs` (over 20 lines), `plugin/scripts/report-progress.mjs` (under 20 lines), `plugin/skills/agent-board/SKILL.md` (under 20 lines), `plugin/CLAUDE.md` (under 20 lines), `src/mcp/instructions.ts` (under 20 lines), `src/mcp/schemas.ts` (over 20 lines), `src/mcp/tools.ts` (over 20 lines), `src/domain/item.ts` (under 20 lines), `src/domain/docSync.ts` (under 20 lines), `src/domain/ownerChecks.ts` (new) (over 20 lines), `src/application/board.ts` (over 20 lines), `src/application/signals.ts` (new) (over 20 lines), `src/infrastructure/d1Repository.ts` (over 20 lines), `src/index.ts` (under 20 lines), `src/api/boardDto.ts` (under 20 lines), `migrations/*` (over 20 lines), `web/src/model.ts` (under 20 lines), `web/src/planningText.ts` (under 20 lines), `web/src/PlannedSection.tsx` (under 20 lines), `web/src/strings.ts` (under 20 lines), `e2e/planning.spec.ts` (under 20 lines), `e2e/fixture.ts` (under 20 lines), `test/docHash.test.ts` (under 20 lines), `test/upsert.test.ts` (over 20 lines), `test/pluginRules.test.ts` (under 20 lines), `test/mcpInstructions.test.ts` (under 20 lines), `test/ownerChecks.test.ts` (new) (over 20 lines), `test/signals.test.ts` (new) (over 20 lines), `docs/clients.md` (under 20 lines), `src/domain/stale.ts` (over 20 lines), `test/stale.test.ts` (over 20 lines)

**Starts after:** part A: none. Part B: ClaudeSkills Slice 632 part B. Part C: none. Part D: none. Part E: none. The board refuses a slice's problem card only once the watcher there has stopped sending one.

#### The owner's words (2027-01-01)

- "I have houndreds of bugs and problems on my board, but only a few planned items. ... I think most of them are outdated."
- "everything in this board is basically a task! as such, someone will do it and then it should be done! that actor is eather me, or the ... agents! so if the actor is the agent, the night run should take it and implement it. and then it should be gone. the same as feature slcies."
- "for the ones that depends on me, there should be conditions that if possible should be automatically checked, like "restart claude code" should be doable by checking which claude session is writing ... for the other missing points, there should be a way for the agent to report it being done and it should happen in the hooks."
- "if an action by me is a precondition for a slice/task/bug etc when that ... is fixed, it means that my work is done/not required anymore."
- "bugs are simply slices that have different type, and implementation plan."
- Asked "Is the plan the only home for bugs, with cards made from it?": "yes".

#### What is there today (read 2027-01-01, `origin/main` `3e569d1`, and the live board)

- Live board, open and not archived (counts only): one project holds over 150 bug and problem cards, about four in five of them under slices already done and most under a week old. The other projects hold about a dozen, some under project names no config lists.
- No cron closes a bug or problem card. A waiting card with no slice behind it closes after 24 hours (`isWaitingClosable`, `src/domain/stale.ts`); bugs and problems have no such rule.
- The plan sync sends only slices, parts, checks and owner cards; `sliceItems` in `plugin/scripts/sync-docs.mjs` hard-codes `type: 'slice'`. So every bug and problem card is an agent's own report.
- `src/mcp/instructions.ts` and its mirror in the plugin skill say nothing about bug or problem cards (the wording is only in `src/mcp/schemas.ts`).
- `itemProblem` (`src/domain/checks.ts`) allows checks and parts only under type slice; `groupBoard` puts type bug in the problems list. So a bug slice stored as type bug would lose its parts, checks and Built state.
- An owner line is `- [owner] **You:** <action> | <steps>`; it is held back by a leading date, "after part X" or an unbuilt row (`heldReason`), and its card closes only when the line leaves the documents (`planOperations`) or an agent calls `mark_done`. No line says how a program can tell it is done.
- `owner-cards.mjs` (UserPromptSubmit) lists the open Needs-you cards and a rule text; closing is left to the agent. `session-identity.mjs` keeps a local file and sends nothing.
- Claude Code docs (checked 2027-01-01, hooks, plugins and cloud pages): SessionStart input carries `session_id` and `source` (`startup`, `resume`, `clear`, `compact`, `fork`); a hook gets `CLAUDE_PLUGIN_ROOT`, `CLAUDE_PLUGIN_DATA` and `CLAUDE_CODE_SESSION_ID`; no field or variable gives the Claude Code version; after a plugin update a running session keeps the old copy until `/reload-plugins` or a new session; skill file edits apply in the running session; a Stop hook can hold a turn once; user plugins do not run in cloud sessions unless turned on for the account.

#### Decisions

Decided by the planning session, 2027-01-01, from the owner's words above unless a line says "owner".

1. **The rule (owner).** Every card is a task. Its actor is an agent or the owner. When the actor has done it, the card is gone. It is written into `plan.md` (*Decisions*) by this plan.
2. **A bug is a slice of another kind.** A slice file may carry `**Type:** bug` under its title (no line means feature). The sync sends it as `kind: "bug"` on the slice item. The item's type stays slice, so parts, checks, the Built state and the night's picking work unchanged; the page shows "Slice 12 · Bug fix" (the label of the board mock, `docs/design/Main.dc.html`).
3. **No agent files a bug card.** The rules text says: a bug or a problem you find is never a card; a problem with the slice you are working on is a blocked step on its card, anything else is written into the plan as a slice of type bug. The server refuses a report that would create a new key of type bug, and one of type problem whose `parent_key` names a slice or part, unless it comes from the plan sync. The refusal text says where to write it. Reports on keys that already exist still work, so old cards can be closed.
4. **A problem card stays only for a run warning** with no slice behind it (a stuck agent outside any slice, a failed release). How those clear is the config repo's own planned work, not this slice.
5. **An owner step says when it is done.** A `**You:**` line may end with `| done when: <check>`. The checks, all read-only:
   - `session after <ISO time>`: every account and machine pair that reported a session start in the 14 days before that time has reported one after it.
   - `plugin after <ISO time>`: every such pair has since reported another installed copy of the plugin than its last one before that time (a reload counts).
   - `signal <name> after <ISO time>`: a script reported that named signal (an install script, for example).
   - `pr <owner>/<repo>#<n> merged` and `file <path> exists`: checked on the PC by the plugin's hook, which then sends the signal for that card.
   A line with no `done when` is one only the owner can say; it stays until the owner answers in a chat, and never expires.
6. **One mechanism: signals.** A signal is a row (name, account, environment, time, value). The SessionStart hook sends `session-start` with the plugin copy's name; scripts send their own. A new tool `report_signal` writes them. Nothing derived is stored: whether a check holds is decided at read from the rows.
7. **Who closes.** The cron closes an owner card whose check holds, with a history note naming what was seen ("session started 2027-01-02 09:14 on account b"). The hook then tells the next session to strike the line in the plan, as it does today for an answered card.
8. **A step needed before some work names it:** `| needed for: Slice N` or `Slice N part X`. When that row is built, the sync stops sending the line, so its card closes as "no longer needed". A check done after the work never carries this.
9. **No guessing hook.** Changed from the draft the owner saw: the draft had a hook at the end of a turn that checks a card the owner's message answered was closed. A hook cannot tell an answer from other text, and a guard denies only what it is sure of. So the hook closes only what a check proved; answered "only you can say" cards stay with the existing prompt rule, and a check below counts how often one stays open.
10. **Cloud sessions send no session signal** unless the plugin is turned on for the account there; a `session after` check counts only the pairs that have reported before.
11. **Slice 94 changes.** Its part B is taken over here: B1's wording is Decision 3, and the attach-by-title rule (B2, B3) is dropped because no new agent card can exist and the old ones are closed by the cleanup slices. Its part A stays.

**A. A bug slice shows as a bug**

**Touches, part A:** `plugin/scripts/sync-docs.mjs` (under 20 lines), `plugin/scripts/sync-docs.test.mjs` (under 20 lines), `src/mcp/schemas.ts` (under 20 lines), `src/domain/item.ts` (under 20 lines), `src/domain/docSync.ts` (under 20 lines), `src/application/board.ts` (under 20 lines), `src/infrastructure/d1Repository.ts` (under 20 lines), `migrations/*` (under 20 lines), `src/api/boardDto.ts` (under 20 lines), `web/src/model.ts` (under 20 lines), `web/src/planningText.ts` (under 20 lines), `web/src/PlannedSection.tsx` (under 20 lines), `web/src/strings.ts` (under 20 lines), `e2e/planning.spec.ts` (under 20 lines), `e2e/fixture.ts` (under 20 lines), `test/docHash.test.ts` (under 20 lines), `test/upsert.test.ts` (under 20 lines)

**Waits for:** none

- [ ] **A1.** Probe: on this PC, print from a SessionStart hook the input's `source`, the folder name behind `CLAUDE_PLUGIN_ROOT` and the account label, for a new session, a resumed one, a headless run, and before and after a plugin update with `/reload-plugins`. Result written here; part C builds on it.
- [ ] **A2.** `sync-docs.mjs` reads `**Type:** bug` from the slice file's header (a reader beside `parkNote`) and sends `kind: "bug"` on the slice item; any other value or no line sends none. `docHash` counts it in both copies (`test/docHash.test.ts`).
- [ ] **A3.** Migration 0019 adds a `kind` column to `items`; the one upsert stores it for a slice and ignores it on any other type; the board data carries `kind` on a slice.
- [ ] **A4.** The page: the kicker reads "Slice 12 · Bug fix" for a slice of kind bug, on the planned, built and done cards and in the drawer. String in `web/src/strings.ts`; an e2e case.
- [ ] **A5.** Tests: a slice file with the line, without it, with an unknown value; a kind sent on a part or a check is ignored; a slice that gains or loses the line changes its hash.

**B. No bug card from an agent**

**Touches, part B:** `src/mcp/instructions.ts` (under 20 lines), `plugin/skills/agent-board/SKILL.md` (under 20 lines), `src/application/board.ts` (under 20 lines), `src/mcp/tools.ts` (under 20 lines), `src/mcp/schemas.ts` (under 20 lines), `test/upsert.test.ts` (over 20 lines), `test/pluginRules.test.ts` (under 20 lines), `test/mcpInstructions.test.ts` (under 20 lines), `docs/clients.md` (under 20 lines)

**Waits for:** A (the refusal text points at the bug slice that part makes visible)

- [ ] **B1.** The rules text of Decision 3, changed in `SERVER_INSTRUCTIONS` and its mirror together; the schema descriptions of `type` and `parent_key` no longer invite a bug or problem card.
- [ ] **B2.** The refusal of Decision 3, one function used by `report_progress` and `upsert_item`; the plan sync and a report on a stored key pass. Tests: new bug key refused, new problem under a slice refused, new problem with no slice accepted, a stored bug card can still be marked done.
- [ ] **B3.** After the deploy, read the live board and close or plan this project's own two open bug cards and the cards under project names no config lists; counts written here.

**C. Signals**

**Touches, part C:** `migrations/*` (under 20 lines), `src/application/signals.ts` (new) (over 20 lines), `src/infrastructure/d1Repository.ts` (over 20 lines), `src/mcp/tools.ts` (under 20 lines), `src/mcp/schemas.ts` (under 20 lines), `plugin/scripts/hooks/session-identity.mjs` (over 20 lines), `plugin/scripts/report-progress.mjs` (under 20 lines), `plugin/CLAUDE.md` (under 20 lines), `test/signals.test.ts` (new) (over 20 lines), `docs/clients.md` (under 20 lines)

**Waits for:** A (uses the result of its probe)

- [ ] **C1.** Migration 0020: a `signals` table (name, account, environment, at, value), unique on name, account, environment and time, thinned to the newest 50 per name, account and environment.
- [ ] **C2.** The tool `report_signal` through the application layer; times normalised to UTC; the write scope of any reporter.
- [ ] **C3.** The SessionStart hook sends `session-start` with the plugin copy's name from A1's probe, fail-open like every reporter; no email or id, the account is the plugin's own label.
- [ ] **C4.** Tests for the tool, the thinning and the hook's payload.

**D. Owner steps close themselves**

**Touches, part D:** `plugin/scripts/sync-docs.mjs` (over 20 lines), `plugin/scripts/sync-docs.test.mjs` (over 20 lines), `plugin/scripts/hooks/owner-cards.mjs` (over 20 lines), `src/domain/ownerChecks.ts` (new) (over 20 lines), `src/domain/docSync.ts` (under 20 lines), `src/application/board.ts` (under 20 lines), `src/infrastructure/d1Repository.ts` (under 20 lines), `src/index.ts` (under 20 lines), `src/mcp/schemas.ts` (under 20 lines), `migrations/*` (under 20 lines), `test/ownerChecks.test.ts` (new) (over 20 lines), `plugin/CLAUDE.md` (under 20 lines)

**Waits for:** C (reads its signals)

- [ ] **D1.** `sync-docs.mjs` reads `| needed for: Slice N` and `Slice N part X` on a `**You:**` line and stops sending the line once that row or part is built (a gate beside `heldReason`). Tests for a built row, an open row, a part, and a line with no such field.
- [ ] **D2.** `sync-docs.mjs` reads `| done when: <check>` and sends it with the owner card (a grouped card keeps one per line); the item stores it (a column added in migration 0020). An unknown check is sent as none and named in the sync's output.
- [ ] **D3.** `src/domain/ownerChecks.ts`: the one rule that decides whether a check holds from the signal rows (Decision 5), with the 14-day pair rule. The cron closes each open owner card whose check holds, with the note of Decision 7; a grouped card closes only when every line's check holds.
- [ ] **D4.** `owner-cards.mjs` checks the two PC kinds (`pr`, `file`) for the listed cards, with fixed read-only commands and a 5-second limit, and sends the card's signal when one holds. It also lists cards a check closed whose line is still in the plan, with the words to strike it.
- [ ] **D5.** A struck owner line (`- [owner] ~~**You:** ...~~ Done`) sends no card and no check. Likely broken today (read from `isOwnerStep` and `checksOf`, not run): the first step is a test that shows what it sends now.
- [ ] **D6.** Tests for every check kind, both outcomes each, and for a card that is reopened when its line changes.

**E. A helper or night card whose run ended closes itself**

**Touches, part E:** `src/domain/stale.ts` (over 20 lines), `src/infrastructure/d1Repository.ts` (over 20 lines), `test/stale.test.ts` (over 20 lines)

**Waits for:** none

Added 2027-01-01 after the owner asked what the page's "Other open items" are. Read on the live board that day: every one in the biggest project was a card of a helper agent (a review, a fix pass, a build, a device test) or of an old night run that had ended without closing it. The cron turns such a card stale and nothing ever closes it. 25 of them, over three projects, were closed by hand that day, with 2 "Waiting on you" cards of night runs whose slices had been built since (the owner's rule: once the work that needed the step is done, the step is no longer needed).

- [ ] **E1.** The cron closes a card of type unplanned that is not doc-synced, whose agent is set and is not `session`, that holds no question (`needs_you` empty), and whose last report is 24 hours old, with the history note "its run ended without closing it". The rule is one function in `src/domain/stale.ts` and its SQL twin, like `isWaitingClosable` / `WAITING_ROWS`. A later report on the key opens it again, as for any done card.
- [ ] **E2.** The cron closes a card of type unplanned that holds a question (not doc-synced, agent not `session`) once the slice or part its `parent_key` names is done, with the note "no longer needed: its slice is done". A card with no `parent_key` stays. The night run sends the key from ClaudeSkills Slice 632 item C5 on; until then this closes nothing of its.
- [ ] **E3.** Tests: the function and the SQL agree for both rules; a card with a question whose slice is open, a session card, a doc-synced card and one reported an hour ago stay; the query plan does not scan all items.

**Verification.**

- `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`.
- Part A: after the deploy and a sync of a repo that has a bug slice, the live board shows that slice with "Bug fix".
- Part B: after the deploy, a test report of a new bug key is refused with the text of Decision 3 (read from the reply), and B3's counts.
- Part C: the live `signals` rows show a `session-start` from this PC after a new session.
- Part E: a day after the deploy, the live board holds no card of E1's kind whose last report is over 25 hours old.
- Part D: an owner line written with `done when: session after <now>` closes its card after a new session on each reporting account, read from the card's history.

**Rules to lift into `CLAUDE.md` at the index pass.**

- A slice's kind (`bug`) is read only from the slice file's `**Type:**` line by the sync; the item's type stays slice.
- The refusal of a new bug card, and of a problem card under a slice, is one function in `src/application/board.ts`; never a second copy.
- Whether an owner step's check holds is only `src/domain/ownerChecks.ts`, derived at read from the signal rows; never stored.

**Not yet verified (goes to `docs/plan/unverified.md` when built).**

- [session] Two weeks after part B is live: count the refused bug and problem reports and the new problem cards, per project (expected: no new card under a slice).
- [session] Two weeks after part D is live: count owner cards closed by a check, closed as no longer needed, and answered in a chat but still open a day later.
