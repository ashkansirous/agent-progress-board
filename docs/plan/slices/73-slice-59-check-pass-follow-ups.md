### Slice 73 — Slice 59 check-pass follow-ups

*Planned 2026-12-02 by the wave 2 coordinator from Slices 59 and 68's reviews. In progress (claimed 2026-12-02, night 2026-12-02-0136 wave 6).*

**Product:** agent-progress-board.

**Migrations:** none.

**Touches:** `src/domain/steps.ts`, `src/domain/stepTypes.ts`, `src/domain/docSync.ts`, `src/application/board.ts`, `web/src/BoardPage.tsx`, `src/application/consumption.ts`, `src/application/ports.ts`, `src/infrastructure/d1Repository.ts`, `src/application/usage.ts`, `src/domain/capCost.ts`, `src/api/boardDto.ts`, `test/`.

## Why

The second check pass of Slice 59 (`reviews/pr-243-check2.md`, five findings) and Slice 68's follow-ups were left open on purpose: check passes converge after the second pass and none is a crash, data-loss, security, privacy or loading finding. They are collected here so none lives only in a review file. Source slices: [59](59-step-and-sync-rule-follow-ups.md), [68](68-consumption-by-thread.md).

## Work

Each item quotes the finding.

- [ ] 1. From Slice 59 check 2 #1 (`src/application/board.ts:259`): "heldRow falls back to stored when `after` dropped an ended check, so a done slice stays done." Scenario: a batch archives check C1 (stored open) and upserts slice S done with checks [C1]; C1 is skipped or screened out; `checksAfterBatch` removes C1 from `after`, `after?.get(C1) ?? stored.get(C1)` returns the stored open row, so S is kept done with no open check left. Fix: when `after` is non-null read only `after` (missing means not counted); keep the stored fallback for the snapshot path only.
- [ ] 2. From check 2 #2 (`src/domain/steps.ts:527`, `storedMatches` / `sameStep`): "Decision 12 says an explicit-id stored step matches by id only, but the id-less path of `sameStep` still matches by label." Scenario: stored `{id:'deploy-1', label:'Deploy'}`; a hook report sends a new id-less `{label:'Deploy'}` (a second deploy); it takes deploy-1's id, times and `blocked_at`. Fix: apply the `hasLabelId` and `ownerKind` restrictions in the id-less branch too.
- [ ] 3. From check 2 #3 (`src/domain/steps.ts:517`, `hasLabelId`): "It guesses from the id's shape whether the id was generated, so it errs both ways." Scenario: stored explicit id `phase/build`, label `build` passes the `endsWith('/build')` test; a report with explicit id `phase/build2`, label `build` is merged into it; any explicit id containing `~` also passes. Fix: record at write time (parse time) whether an id was generated or explicit, never infer it from the string.
- [ ] 4. From check 2 #4 (`src/domain/docSync.ts:276`): "`checksAfterBatch` drops only the keys named in `ending`; checks of an ended slice stay counted in `after` and `slicesHoldingOpenChecks` still lists that slice." Scenario: a batch archives slice S (open check C) and another upsert re-parents C or sends T with no `checks`; C stays counted under S. Fix: also drop checks whose parent is an ending slice, or document that they stay.
- [ ] 5. From check 2 #5 (`web/src/BoardPage.tsx:41`): "`builtKeys` reads only `groups[].built`; with no `groups`, or an item outside the groups, a Built slice shows plain Done." Scenario: a payload without groups, or a done slice with an open check outside the window, shows Done on the tile and drawer while the checks line shows one still to do. Fix: accept if `groups` is always present; otherwise add a test for a payload with no groups.
- [ ] 6. From Slice 68's follow-ups: chats are one thread per environment, not per session, because `SessionWindow` has no key. Per session (Slice 68 Decision 5) needs a `key` on `SessionWindow` in `src/application/ports.ts` and `SESSION_WINDOWS` / `sessionWindowsFrom` in `src/infrastructure/d1Repository.ts`, then `src/application/consumption.ts` places each chat by it; test in `test/`.

## Verification

- A test per item in `test/`, in the form of the scenario written above.
- Item 6 also shows on the live Consumption page (the check "Chat placement per session" in Slice 68's *Not yet verified*).

## Not yet verified

None yet; nothing is built.
