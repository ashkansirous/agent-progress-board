# Slice 76 — Steady plugin tests and sync-docs reads under load

*Built 2026-12-03, merged as PR #269 (8bc63eb). Checks green: lint, typecheck, `npm test` (vitest 1254, node 689 pass); the three touched plugin test files passed 3 reruns each.*

**Product:** agent-progress-board.

*Plan-cleanup check 2026-12-03: close. PR #269 MERGED 2026-12-03T11:21:34Z; all three work items ticked and present on origin/main (`gitTimeoutOf`, `TEST_CALL_TIMEOUT_MS`); the row is in slices-done; the only open line is the [session] check, which stays in unverified.md and does not hold the slice.*

**Touches:** `plugin/scripts/report-progress.mjs`, `plugin/scripts/report-progress.test.mjs`, `plugin/scripts/hooks/hooks.test.mjs`, `plugin/scripts/hooks/hook-input.mjs`, `plugin/scripts/sync-docs.mjs`, `plugin/scripts/sync-docs.test.mjs`.

## Why

Under host load (parallel worktree suites, night waves) three things failed on 2026-12-02 and passed alone: two plugin tests and the sync-docs git read. Each time a short timeout fired before a slow process answered.

## Work items

1. [x] `report-progress.test.mjs` "a git that fails (not a timeout) still reports under the folder name": the spawned CLI uses `GIT_SLUG_TIMEOUT_MS` (2000 ms, `report-progress.mjs:166`) and has no override, so a loaded host turns the fake git (a copy of node.exe) into a timeout. Add an env override read only by the CLI entry (default stays 2000), set it in the test, or make the fake git exit instantly. Seen 4 times (Slice 62 runs x3, Slice 74 run x1).
2. [x] `hooks.test.mjs` failed at :539 (twice) and :525 (once) under parallel load, 140/140 alone. Not proven: the hook's `HOOK_TIMEOUT_MS` (2000 ms, `hook-input.mjs:14`) ends the call before the fake board's handler writes the goal file. Reproduce under load, prove the cause, then pass a longer timeout in the test env or wait on the board's write; never lengthen the real hook timeout.
3. [x] `sync-docs` printed "could not read docs/plan/slices/<n>-*.md, nothing sent" for a different file each time and sent on rerun. Its git calls have 10 s each and a 30 s deadline (`GIT_CALL_TIMEOUT_MS`, `GIT_DEADLINE_MS`); not proven which fired. Log which (call timeout, deadline, or git error) in the stderr line, reproduce under load, then fix (retry once, or raise the deadline) keeping fail-open.

## Done when

The three tests/reads pass 20 times in a row while a second full `npm test` runs beside them; no real timeout in the hooks is lengthened.

#### Not yet verified

- [x] [session] The cause of items 2 and 3 was not reproduced under load (the longer test timeouts and the one retry rest on the likely cause), and the "20 passes in a row beside a second full `npm test`" check has not been run. Live check 2026-12-03 (final): passed. The three touched plugin test files passed 20 of 20 runs in a row (330 tests each) while five full `npm test` runs overlapped them (all green); no sync-docs "could not read" line appeared. The Done-when check is met; the flakes did not reproduce, so their cause stays unproven. Removed from unverified.md.

#### Changed while building

- Item 1: `AGENT_BOARD_GIT_TIMEOUT_MS` is read only by the CLI entry in `report-progress.mjs` (`gitTimeoutOf`, default 2000 ms); the test sets it. No hook reads it.
- Item 2: `hooks.test.mjs` passes a longer timeout (`TEST_CALL_TIMEOUT_MS`) in its own options; the real `HOOK_TIMEOUT_MS` is unchanged.
- Item 3: `sync-docs.mjs` names the failure in its stderr line (`failureReason`: deadline, call timeout or git error) and retries a timed-out git call once, inside the deadline.

#### From review

- review read: `reviews/s76-high.md` findings 9/9 "Slice item 2 says: reproduce under load, prove the cause, then fix."
- review read: `reviews/s76-medium.md` findings 4/4 "`isCallTimeout` treats any `signal === 'SIGTERM'` as a call timeout."
- High findings #1, #3, #4, #7, #8, #9 have no skip line: not skipped.
- Medium found 4 lows (nits); none applied.
- Skipped #1 (`reviews/s76-medium.md`): "`isCallTimeout` treats any `signal === 'SIGTERM'` as a call timeout." - the worst case is one extra bounded retry and a misleading log word; the caller chose not to apply it.
- Skipped #2 (`reviews/s76-medium.md`): "`failureReason` gives "git error" with no detail for a spawn failure" - a diagnostic nit with no effect on what is sent; the caller chose not to apply it.
- Skipped #3 (`reviews/s76-medium.md`): "Timeout predicates duplicated: `isCallTimeout` here and `isGitTimeout` in report-progress.mjs" - the same nit as high #6; the caller chose not to apply it.
- Skipped #4 (`reviews/s76-medium.md`): "Tests that spawn `WAITING_HOOK` / `DONE_HOOK` as child processes keep the real 2 s hook timeout" - marked pre-existing by the review and outside the slice's three named flakes; the caller chose not to apply it.

- Skipped #2 (`reviews/s76-high.md`): "Slice item 2 says: reproduce under load, prove the cause, then fix." - reproduction not done; recorded above as not yet verified.
- Skipped #5 (`reviews/s76-high.md`): "`failureReason` prints only "git error" for a spawn failure: such an error has `code` (EAGAIN, ENOENT) but no `status`." - diagnostic nit, the caller chose not to apply it.
- Skipped #6 (`reviews/s76-high.md`): "`isCallTimeout` duplicates `isGitTimeout` in `report-progress.mjs:169` (`code === 'ETIMEDOUT' || killed === true`), with a different second test (`signal === 'SIGTERM'`)." - nit, the caller chose not to apply it.
