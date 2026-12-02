### Slice 73 — Slice 59 check-pass follow-ups

*Planned 2026-12-02 by the wave 2 coordinator from Slices 59 and 68's reviews. Built 2026-12-02 (night 2026-12-02-0136 wave 6), merged as PR #259 (3e7e8a0), live with the next batched release; the live Consumption page check is not yet done.*

*Live check 2026-12-02 (plan-cleanup): the batched release of 83f2780 called the deploy hook at 13:53:51Z; `wrangler deployments list` shows deployment 517c58cd at 13:55:10Z, so this slice is live. Its live Consumption page check stays in unverified.md.*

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
- `npm test`: 61 files, 1245 tests passed.
- Item 6 also shows on the live Consumption page (the check "Chat placement per session" in Slice 68's *Not yet verified*).

## Not yet verified

- [owner] Live Consumption page, after the batched release: thread names are the session cards' titles, the remainder thread's points spread over the windows, and the newest bucket shows no spike (item 6; Slice 68's "Chat placement per session").

*Changed while building:*

- Steps store `generated_id` (explicit id = false). Steps stored before this keep the old id-shape guess; a resend writes an explicit boolean (item 3).
- Chat threads are one per session (`chat:<session key>`, named by the session card's title). Every session is clipped to the range first; one with no positive time in it has no thread. A remainder thread `chat-env:<environment>` folds in the in-range sessions whose share is under `NO_PLACED_POINTS` and carries their clipped spans (the in-range sessions, else the whole range, when none); a remainder under the floor joins the largest own thread instead. A session with no card title is named by its environment and the last six characters of its key (item 6).
- Decision: an environment's chat points are split between its sessions by in-range worked duration (`sessionWeights`, on spans clipped to the range), not by when the growth happened. Deliberate; a split per merged window is not built.
- `checksAfterBatch` drops an upserted check with no parent whose stored parent is an ending slice (item 4).
- `heldRow` reads only the batch outlook when there is one; the stored fallback stays for the snapshot path (item 1).
- `builtKeys` moved to `web/src/cards.ts`.

*Checks:* lint 0, typecheck 0, `npm test` 1245 pass (61 files) after the check-3 redesign, e2e 426 pass / 8 skipped (run before it; the redesign is Worker-only and the e2e tests fake `/api/board`).

#### From review

- Review files read: `reviews/pr-259-high.md` (8 findings) and `reviews/pr-259-medium.md` (6 findings).
- High #1-7: fixed.
- Skipped #8 (`reviews/pr-259-high.md`): "None of the six Work items is ticked" - a documentation finding, not a code fix; this docs pass ticked the items and recorded the live check.
- Medium #1-4 and #6: fixed.
- Skipped #5 (`reviews/pr-259-medium.md`): "With a batch outlook, `heldRow` ignores `stored`." - `planBatch` throws on a skipped child before `heldRow` runs, so `after` always covers every stored row in that path; the pass 1 test pins the fallback.
- Check pass (`reviews/pr-259-check.md`) #1-3 and #5: fixed (#1 recorded as the Decision above, #5 as tests).
- Skipped #4 (`reviews/pr-259-check.md`): "src/domain/docSync.ts:286, important (arguable: it may be the intended "written as sent" rule of review 1 item 6)." - pass 1 pins an explicitly parented check as written as sent.
- Skipped #6 (`reviews/pr-259-check.md`): "src/domain/steps.ts:321, nit. For a resent stored step with no mark," - legacy rows only; the medium-pass fix 6 writes an explicit boolean from the shape once, and that is the wanted result.
- Check pass 2 (`reviews/pr-259-check-2.md`) #1-2: fixed (remainder spans chosen by positive in-range overlap, `remainderSpans` in `src/application/consumption.ts`).
- Skipped #3 (`reviews/pr-259-check-2.md`): "src/application/consumption.ts:241, nit." - names come from the session cards' titles by the rule at line 38; two cards titled alike are titled alike by their owner, and untitled ones now differ.
- Check pass 3 (`reviews/pr-259-check-3.md`) #1-5: fixed, as one redesign of `chatThreads` in `src/application/consumption.ts`: weights are on spans clipped to the range, remainder spans fall back to the whole range, and a sub-floor remainder joins the largest thread.
- Skipped #1 (`reviews/pr-259-check-4.md`): "uses an absolute `POINTS_EPSILON = 1e-9`" - placed points are cap points in the hundreds, far from 1e7, and the worst case adds float noise to the largest thread.
- Skipped #2 (`reviews/pr-259-check-4.md`): "the thread list and chart series can grow" - the page already folds threads to the top N (Slice 68 `foldTop`), so hundreds of sessions show as one folded row.
- Skipped #3 (`reviews/pr-259-check-4.md`): "Two sessions with the same title show identical names." - same as the check-2 skip: names come from the card titles by the rule at line 38.
- Skipped #4 (`reviews/pr-259-check-4.md`): "No test for a session straddling" - a test gap only; the straddling cases are covered by the scenario tests of the check-3 fixes.
- Skipped #5 (`reviews/pr-259-check-4.md`): "has no comment that it must stay disjoint" - a comment only, and the thread-key test fails if the prefixes collide.

#### For CLAUDE.md (lifted 2026-12-02)

- A step's `generated_id` is set only by `generatedMark` / `placeIds` in `src/domain/steps.ts` (Slice 73: docs/plan/slices/73-slice-59-check-pass-follow-ups.md).
- The chat thread split is only `chatThreads` / `sessionWeights` in `src/application/consumption.ts` (Slice 73: docs/plan/slices/73-slice-59-check-pass-follow-ups.md).
