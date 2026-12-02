### Slice 59 — Step and sync rule follow-ups from Slice 51's reviews (bug)

*In progress (wave 2026-12-02), draft PR.*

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
9. **Item 9 (pr-243-high #1):** `items=` keeps its old meaning (top-level items sent); the result line adds a separate
   `rows=<expanded count>` field at its end, and the test proves `created` never exceeds `rows`.
3. **Item 6:** a hook merge needs both `source: "hook"` and the `agent-` id prefix (as today); add a test that a
   non-hook report with an `agent-plumbing` step keeps it. No new auth path (root CLAUDE.md).
4. **Item 9:** find the cause from the code of `plugin/scripts/sync-docs.mjs` and the board's sync count; fix it and add a
   test that `created` never exceeds the items sent. If the cause cannot be found from code, write what was ruled out
   in this file and leave the check in *Not yet verified*.

*Check 2026-11-26 (plan-cleanup-check): keep open, not started. No commit mentions Slice 59 beyond planning, and `steps.ts` and `docSync.ts` have no commits since Slice 51/55. Item 1 re-read: `ownerBlockedSince` (steps.ts:631) still uses `started_at`. Item 2 re-read: `stepProgress` (steps.ts:641) still returns null for empty steps even with `openChecks`. Items 3-8 not re-proved line by line; no change landed in their files. Item 9: user-says finds nothing the user said on it. No outside waits in this slice.*

**Touches:** `src/domain/steps.ts`, `src/domain/docSync.ts`, `src/infrastructure/d1Repository.ts`, `plugin/scripts/hooks/`, `plugin/scripts/sync-docs.mjs` and its test, `src/api/board.ts`, `src/application/board.ts`, `src/domain/upsert.ts`, `src/domain/stepTypes.ts`, `src/mcp/instructions.ts`, `src/mcp/schemas.ts`, `plugin/skills/agent-board/SKILL.md`, `web/src/Tile.tsx`, `web/src/Detail.tsx`, `web/src/stepsText.ts`, `web/src/stepsView.tsx`, `web/src/cards.ts` (`ownerBlockedText`), `web/src/strings.ts`, `test/`, `e2e/` (step tests).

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
- [ ] 9. **Doc-sync counts that don't add up** (moved from ClaudeSkills Slice 29 item 13, 2026-11-26; from ClaudeSkills Slice 23 item 11). Quoted: "print-the-damn-book's first sync printed `items=10 created=18` (night 1526, a7102e6d entries 1140, 1155; only in `docs/plan/notes/2026-11-17-1526-feedback-loop.md:78`). Find why. Verify: the created count equals the repo's plan rows new to the board." ClaudeSkills `docs/plan/unverified.md` also says: "doc-sync counts (`items=10 created=18`) moved to the agent-progress-board repo's plan; not built here, so this check is tracked in that repo".

Dropped as already fixed: "`timeFields` sends echoed times with no source" (`goal-reminder.mjs` now skips `stamped` and sends a source only when given).

## Not yet verified
- Item 9: cause found in code (the result line's `items=` counted top-level items while `created` counts the rows the board counts, parts and checks included; the line keeps `items=` and now ends with `rows=<expanded count>`, tested through `buildSnapshot`, `planOperations` and `sendChunks` against a fake board). The check "the created count equals the repo's plan rows new to the board" needs a real first sync of a repo and stays open.

#### From review
- Skipped #5 (`reviews/pr-243-medium.md`): "A step blocked before this change has no `blocked_at`; `blockedSince` stays null so the old wrong `started_at` fallback shows until it leaves blocked." - Decision 5 says a step stored before this change falls back to `started_at`; existing blocked cards keep the old time until they leave blocked.

#### For CLAUDE.md
- `hasStoredOpenCheck` (`src/domain/docSync.ts`) is the in-memory twin of `OPEN_CHECK_OF` in `src/infrastructure/d1Repository.ts`, built on `isCountedCheck`; `test/batch.test.ts` holds them equal. Change `OPEN_CHECK_OF`, `isCountedCheck` and it together (Slice 59 Decision 8, review 2 #3).
