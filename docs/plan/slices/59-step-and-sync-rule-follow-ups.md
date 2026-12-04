### Slice 59 — Step and sync rule follow-ups from Slice 51's reviews (bug)

*Built 2026-12-02 (items 1-9, Decisions 1-12), merged as PR #243 (4125477); not yet verified live (see *Not yet verified*). Built in the cloud (run cse_012UYzYT1JQxqaALw6YQ6QKy), fixed locally.*

*Planned 2026-11-26 by plan-cleanup, moved out of Slice 51.*

**Product:** agent-progress-board.

**Migrations:** none.

## Decisions (coordinator, wave 2026-12-02)

1. **Item 8:** change it. An `apply_batch` upsert with no checks field reads the stored open checks by the same rule
   `report_progress` uses (one rule, never a copy), so a done slice with a counted open check is not reopened by it.
2. **Item 7:** an unknown `waits_on` or state drops only that step's bad field to its default (`work`, `pending`), never
   the whole list; a blocked step with an empty note is stored with no note instead of refusing the report (the
   backend returns data, not copy: the page shows its own string-table text for a blocked step with no note). The
   rules text changes in `src/mcp/instructions.ts` and the mirror in `plugin/skills/agent-board/SKILL.md` together, and
   the schema description in `src/mcp/schemas.ts`, so none still calls the note required.
5. **Item 1 (after review 1, pr-243-high #2, #3):** the time a step entered blocked is its own field, `blocked_at`, on the
   stored step (`src/domain/stepTypes.ts`; JSON in `items.steps`, no migration). The server stamps it when a step's state
   moves from not blocked to blocked, whatever times the client echoes, keeps it while the step stays blocked and clears
   it when the step leaves blocked. `started_at` and `betterTime` are never touched by it. `ownerBlockedSince` reads
   `blocked_at`, falling back to `started_at` for a step stored before this change.
6. **Item 2 (pr-243-high #4):** the checks-only bar must reach the page: `TileSteps` (`web/src/Tile.tsx`) and
   `StepsSection` (`web/src/Detail.tsx`) show it when steps are empty and open checks exist.
7. **Item 3 (pr-243-high #5):** the label fallback in `storedMatch` matches only a stored step of the same owner kind
   (never an agent row or a mirrored task row for a session step, or the reverse), so no id is duplicated.
8. **Item 8 (pr-243-high #7):** no second copy of the open-check rule: use `isCountedCheck` (or the one repository read
   built on it) as root CLAUDE.md says.
10. **Built text (pr-243-check #1, second strike in the status text):** the page never decides Built itself. The rule is
    `isBuilt` in `src/domain/boardGroups.ts` (slice, done, an open check; steps or not), and the page already gets the
    server's `built` list from `groupBoard`. The status text reads "Built" exactly when the item's key is in that list;
    `isChecksOnly` decides only the steps line and the bar, never the status word.
11. **Open checks after a batch (pr-243-check #2, second strike in `slicesWithOpenChecks`):** replace the `ending` set by
    one pure function that builds each check's state after the whole batch (the batch's upsert wins over the stored row
    for status and parent; an archive or close in the batch removes it) and counts only `isCountedCheck` rows under
    each slice. Unit tests: a check upserted done, moved to another parent, archived, and a new open check in the batch.
12. **Label fallback (pr-243-check #3, third round on matching):** the label fallback applies only to a stored step whose
    id was generated from its label (not an explicit id) and that no sent step claims by id. A stored step with an explicit
    id is matched by id only, so a genuinely new step is never merged into an old one. Tests: rename of an id-less step
    keeps its times; a new step with a stored step's label but a new explicit id stays separate.
9. **Item 9 (pr-243-high #1):** `items=` keeps its old meaning (top-level items sent); the result line adds a separate
   `rows=<expanded count>` field at its end, and the test proves `created` never exceeds `rows`.
3. **Item 6:** a hook merge needs both `source: "hook"` and the `agent-` id prefix (as today); add a test that a
   non-hook report with an `agent-plumbing` step keeps it. No new auth path (root CLAUDE.md).
4. **Item 9:** find the cause from the code of `plugin/scripts/sync-docs.mjs` and the board's sync count; fix it and add a
   test that `created` never exceeds the items sent. If the cause cannot be found from code, write what was ruled out
   in this file and leave the check in *Not yet verified*.

*Check 2026-11-26 (plan-cleanup-check): keep open, not started. No commit mentions Slice 59 beyond planning, and `steps.ts` and `docSync.ts` have no commits since Slice 51/55. Item 1 re-read: `ownerBlockedSince` (steps.ts:631) still uses `started_at`. Item 2 re-read: `stepProgress` (steps.ts:641) still returns null for empty steps even with `openChecks`. Items 3-8 not re-proved line by line; no change landed in their files. Item 9: user-says finds nothing the user said on it. No outside waits in this slice.*

**Touches:** `src/domain/steps.ts`, `src/domain/docSync.ts`, `src/infrastructure/d1Repository.ts`, `plugin/scripts/hooks/`, `plugin/scripts/sync-docs.mjs` and its test, `src/api/board.ts`, `src/application/board.ts`, `src/domain/upsert.ts`, `src/domain/stepTypes.ts`, `src/mcp/instructions.ts`, `src/mcp/schemas.ts`, `plugin/skills/agent-board/SKILL.md`, `web/src/Tile.tsx`, `web/src/Detail.tsx`, `web/src/stepsText.ts`, `web/src/stepsView.tsx`, `web/src/cards.ts` (`ownerBlockedText`), `web/src/BoardPage.tsx` and `web/src/view.tsx` (the built set, Decision 10), `web/src/SessionCards.tsx`, `web/src/SessionDrawer.tsx` (pass `t`), `web/src/strings.ts`, `test/`, `e2e/` (step tests).

## Why
Slice 51 was built and is live; its review rounds left follow-ups that are real but not its own work. Each is quoted from Slice 51's file (From review / G).

## Work
- [x] 1. `ownerBlockedSince` uses the step's old `started_at`, so the card shows "waiting on you" since the step began, not since it was blocked. Stamp when the step entered blocked. (Still true on origin/main.)
- [x] 2. `stepProgress` returns null for empty steps even with open checks: a slice with checks only shows no bar or count. (Still true: `if (!steps || steps.length === 0) return null`.)
- [x] 3. `hookStep`/`hookLevel`: a sent step with an id and a renamed label never matches a stored id-less step; stored non-agent children are lost on the next hook report.
- [x] 4. `statusAfterSync` keep-done decision uses the snapshot's checks, `OPEN_CHECK_OF` counts every check row under the parent; add an equality test.
- [x] 5. `orderedTimes`: confirm every `normalizeSteps` caller passes `now`, or test the null path (end becomes `start.at`, stamped, 0 s step).
- [x] 6. Agent rows are identified only by the `agent-` id prefix and `source: "hook"` is trusted; a session step with id `agent-plumbing` is dropped or moved by a hook report, and any client can trigger the hook merge.
- [x] 7. `isStoredStep` rejects an unknown `waits_on` or state, so a rollback or bad value makes the whole step list parse as null; a blocked step with an empty note refuses the whole report instead of defaulting the note.
- [x] 8. An `apply_batch` upsert of a done slice sent as in progress with no checks field ignores its stored open checks and reopens it (fits Slice 50's revive rule; decide whether to change).
- [x] 9. **Doc-sync counts that don't add up** (moved from ClaudeSkills Slice 29 item 13, 2026-11-26; from ClaudeSkills Slice 23 item 11). Quoted: "print-the-damn-book's first sync printed `items=10 created=18` (night 1526, a7102e6d entries 1140, 1155; only in `docs/plan/notes/2026-11-17-1526-feedback-loop.md:78`). Find why. Verify: the created count equals the repo's plan rows new to the board." ClaudeSkills `docs/plan/unverified.md` also says: "doc-sync counts (`items=10 created=18`) moved to the agent-progress-board repo's plan; not built here, so this check is tracked in that repo".

Dropped as already fixed: "`timeFields` sends echoed times with no source" (`goal-reminder.mjs` now skips `stamped` and sends a source only when given).

## Changed while building
- Item 1 became its own field: `blocked_at` on the stored step, stamped by the server (Decision 5), not a stamped `started_at`.
- The checks-only bar reaches the page (tile and drawer) with "N checks to do"; a done slice with an open check reads Built from the server's `built` list (Decisions 6, 10).
- The label fallback applies only to a same-owner-kind stored step whose id was generated from its label (Decisions 7, 12). `apply_batch` counts open checks after the whole batch through `checksAfterBatch` (Decision 11).
- A blocked step with no note is stored with none; the page shows "No reason given" from its string table. The rules text, `plugin/skills/agent-board/SKILL.md` mirror and `src/mcp/schemas.ts` no longer call the note required.
- Item 9: `items=` keeps its meaning (top-level items sent); the sync line adds `rows=<expanded count>` (Decision 9).

## Known gaps (from review 2 of the check pass)
- Item 8: a batch that closes or archives a check can still keep the slice done through `heldRow` (`src/application/board.ts`), because it falls back to the stored row when the batch dropped the check.
- Item 3: an id-less new step can still match a stored step that has an explicit id; `hasLabelId` (`src/domain/steps.ts`) guesses from the id's shape whether the id was generated, instead of recording it.

## Not yet verified
- [session] A real hook report keeps renamed steps' times. **Passed (live check 2026-12-04):** after a real TaskUpdate rename, the step kept its observed `started_at` (00:07:48.351Z) and got an observed `done_at` (00:07:56.397Z).
- [chrome] A checks-only slice tile shows its bar and "N checks to do" on the live board after release.
- [session] A blocked step with no note is accepted live.
- Item 9: cause found in code (the result line's `items=` counted top-level items while `created` counts the rows the board counts, parts and checks included; the line keeps `items=` and now ends with `rows=<expanded count>`, tested through `buildSnapshot`, `planOperations` and `sendChunks` against a fake board). The check "the created count equals the repo's plan rows new to the board" needs a real first sync of a repo and stays open.

#### From review
- review read: `reviews/pr-243-high.md` findings 10/10: all 10 applied (outcome Fixed for each).
- Medium pass, all seven findings read: six applied, one left unapplied (the line below).
- review read: `reviews/pr-243-check.md` findings 5/5: all 5 applied.
- review read: `reviews/pr-243-check2.md` findings 5/5: all 5 left open, moved to a follow-up slice the index pass wrote as [Slice 73](73-slice-59-check-pass-follow-ups.md) (check passes converge after the second pass and none is a crash, data-loss, security, privacy or loading finding). Not skips. Refs: #1 `heldRow` keeps a slice done after a batch drops its check (`src/application/board.ts:259`); #2 id-less path of `sameStep` still matches by label (`src/domain/steps.ts:527`); #3 `hasLabelId` guesses from the id's shape (`src/domain/steps.ts:517`); #4 `checksAfterBatch` keeps checks of an ended slice counted (`src/domain/docSync.ts:276`); #5 `builtKeys` reads only `groups[].built` (`web/src/BoardPage.tsx:41`).
- Skipped #5 (`reviews/pr-243-medium.md`): "A step blocked before this change has no `blocked_at`; `blockedSince` stays null so the old wrong `started_at` fallback shows until it leaves blocked." - Decision 5 says a step stored before this change falls back to `started_at`; existing blocked cards keep the old time until they leave blocked.

#### For CLAUDE.md (lifted 2026-12-02)
- When a step entered blocked is only `blocked_at`, stamped by the server in `src/domain/steps.ts`; `ownerBlockedSince` reads it and never `started_at` for a new step (Slice 59: docs/plan/slices/59-step-and-sync-rule-follow-ups.md).
- The page's Built word comes only from the server's `built` list (`groupBoard`); the page never derives Built (Slice 59: docs/plan/slices/59-step-and-sync-rule-follow-ups.md).
- `hasStoredOpenCheck` (`src/domain/docSync.ts`) is the in-memory twin of `OPEN_CHECK_OF` in `src/infrastructure/d1Repository.ts`, built on `isCountedCheck`; `test/batch.test.ts` holds them equal. Change `OPEN_CHECK_OF`, `isCountedCheck` and it together (Slice 59 Decision 8, review 2 #3).

## Notes moved from CLAUDE.md (2026-12-02)

- `hasStoredOpenCheck` (`src/domain/docSync.ts`) is the in-memory twin of `OPEN_CHECK_OF` in `src/infrastructure/d1Repository.ts`, built on `isCountedCheck`; `test/batch.test.ts` holds them equal. Change `OPEN_CHECK_OF`, `isCountedCheck` and it together (Slice 59: docs/plan/slices/59-step-and-sync-rule-follow-ups.md).
