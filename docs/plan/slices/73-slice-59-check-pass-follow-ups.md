### Slice 73 — Slice 59 check-pass follow-ups

*Planned 2026-12-02 by the wave 2 coordinator from Slices 59 and 68's reviews. Built 2026-12-02 (night 2026-12-02-0136 wave 6), PR #259, not merged; the live Consumption page check is not yet done.*

**Product:** agent-progress-board.

**Migrations:** none.

**Touches:** `src/domain/steps.ts`, `src/domain/stepTypes.ts`, `src/domain/docSync.ts`, `src/application/board.ts`, `web/src/BoardPage.tsx`, `src/application/consumption.ts`, `src/application/ports.ts`, `src/infrastructure/d1Repository.ts`, `src/application/usage.ts`, `src/domain/capCost.ts`, `src/api/boardDto.ts`, `web/src/cards.ts` (`builtKeys` moved there), `test/`.

## Why

The second check pass of Slice 59 (`reviews/pr-243-check2.md`, five findings) and Slice 68's follow-ups were left open on purpose: check passes converge after the second pass and none is a crash, data-loss, security, privacy or loading finding. They are collected here so none lives only in a review file. Source slices: [59](59-step-and-sync-rule-follow-ups.md), [68](68-consumption-by-thread.md).

## Work

Each item quotes the finding.

- [x] 1. From Slice 59 check 2 #1 (`src/application/board.ts:259`): "heldRow falls back to stored when `after` dropped an ended check, so a done slice stays done." Scenario: a batch archives check C1 (stored open) and upserts slice S done with checks [C1]; C1 is skipped or screened out; `checksAfterBatch` removes C1 from `after`, `after?.get(C1) ?? stored.get(C1)` returns the stored open row, so S is kept done with no open check left. Fix: when `after` is non-null read only `after` (missing means not counted); keep the stored fallback for the snapshot path only.
- [x] 2. From check 2 #2 (`src/domain/steps.ts:527`, `storedMatches` / `sameStep`): "Decision 12 says an explicit-id stored step matches by id only, but the id-less path of `sameStep` still matches by label." Scenario: stored `{id:'deploy-1', label:'Deploy'}`; a hook report sends a new id-less `{label:'Deploy'}` (a second deploy); it takes deploy-1's id, times and `blocked_at`. Fix: apply the `hasLabelId` and `ownerKind` restrictions in the id-less branch too.
- [x] 3. From check 2 #3 (`src/domain/steps.ts:517`, `hasLabelId`): "It guesses from the id's shape whether the id was generated, so it errs both ways." Scenario: stored explicit id `phase/build`, label `build` passes the `endsWith('/build')` test; a report with explicit id `phase/build2`, label `build` is merged into it; any explicit id containing `~` also passes. Fix: record at write time (parse time) whether an id was generated or explicit, never infer it from the string.
- [x] 4. From check 2 #4 (`src/domain/docSync.ts:276`): "`checksAfterBatch` drops only the keys named in `ending`; checks of an ended slice stay counted in `after` and `slicesHoldingOpenChecks` still lists that slice." Scenario: a batch archives slice S (open check C) and another upsert re-parents C or sends T with no `checks`; C stays counted under S. Fix: also drop checks whose parent is an ending slice, or document that they stay.
- [x] 5. From check 2 #5 (`web/src/BoardPage.tsx:41`): "`builtKeys` reads only `groups[].built`; with no `groups`, or an item outside the groups, a Built slice shows plain Done." Scenario: a payload without groups, or a done slice with an open check outside the window, shows Done on the tile and drawer while the checks line shows one still to do. Fix: accept if `groups` is always present; otherwise add a test for a payload with no groups.
- [x] 6. From Slice 68's follow-ups: chats are one thread per environment, not per session, because `SessionWindow` has no key. Per session (Slice 68 Decision 5) needs a `key` on `SessionWindow` in `src/application/ports.ts` and `SESSION_WINDOWS` / `sessionWindowsFrom` in `src/infrastructure/d1Repository.ts`, then `src/application/consumption.ts` places each chat by it; test in `test/`.

## Verification

- A test per item in `test/`, in the form of the scenario written above.
- Item 6 also shows on the live Consumption page (the check "Chat placement per session" in Slice 68's *Not yet verified*).

## Not yet verified

- [owner] Live Consumption page, after the batched release: thread names are the session cards' titles, the remainder thread's points spread over the windows, and the newest bucket shows no spike (item 6; Slice 68's "Chat placement per session").

*Changed while building:*

- Steps store `generated_id` (explicit id = false). Steps stored before this keep the old id-shape guess; a resend writes an explicit boolean (item 3).
- Chat threads are one per session (`chat:<session key>`, named by the session card's title). A remainder thread `chat-env:<environment>` carries the environment's session spans and folds in sessions that ended before the range and shares under `NO_PLACED_POINTS` (item 6).
- `checksAfterBatch` drops an upserted check with no parent whose stored parent is an ending slice (item 4).
- `heldRow` reads only the batch outlook when there is one; the stored fallback stays for the snapshot path (item 1).
- `builtKeys` moved to `web/src/cards.ts`.

*Checks:* lint 0, typecheck 0, `npm test` 1236 pass (61 files), e2e 426 pass / 8 skipped.

#### From review

- Review files read: `reviews/pr-259-high.md` (8 findings) and `reviews/pr-259-medium.md` (6 findings).
- High #1-7: fixed.
- Skipped #8 (`reviews/pr-259-high.md`): "None of the six Work items is ticked" - a documentation finding, not a code fix; this docs pass ticked the items and recorded the live check.
- Medium #1-4 and #6: fixed.
- Skipped #5 (`reviews/pr-259-medium.md`): "With a batch outlook, `heldRow` ignores `stored`." - `planBatch` throws on a skipped child before `heldRow` runs, so `after` always covers every stored row in that path; the pass 1 test pins the fallback.

#### For CLAUDE.md

- A step's `generated_id` is set only by `generatedMark` / `placeIds` in `src/domain/steps.ts` (Slice 73: docs/plan/slices/73-slice-59-check-pass-follow-ups.md).
- The chat thread split is only `chatThreads` / `sessionWeights` in `src/application/consumption.ts` (Slice 73: docs/plan/slices/73-slice-59-check-pass-follow-ups.md).
