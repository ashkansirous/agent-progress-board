# Slice 85 — Plugin scripts: tests that prove Slices 83 and 84 (low)

*Built 2026-12-03, merged as PR #297 (aed9c3c) on 2026-12-04. Checks green: lint, typecheck, `npm test` (61 files, 1263 tests), plugin node tests (717 pass, 0 fail).*

**Product:** Shared (plugin)

**Touches:** `plugin/scripts/usage-tick.mjs` (start-up handlers), `plugin/scripts/hooks/hooks.test.mjs`, `plugin/scripts/report-fix.test.mjs`, `plugin/scripts/usage-tick.test.mjs`, `plugin/scripts/step-cost.test.mjs`.

**Found:** feedback loop 2026-12-03-2238 ([note](../notes/2026-12-03-2238-feedback-loop.md)). Slice 83's check pass (`slice-83-check-medium.md`, five nits) and its fix rounds left these out of the slice file; Slice 84's record says its race test fails on the old design only by shape, not by a real race.

**Work:**
- [x] 1. A late-throw child test for each script that got the `uncaughtException`/`unhandledRejection` handlers in Slice 83 (`report-fix.mjs`, `usage-tick.mjs`, `hooks/session-done.mjs`, `hooks/session-waiting.mjs`); today only `report-progress.mjs` has one. Verify: each test fails when its handler is removed.
- [x] 2. `usage-tick.mjs` registers its handlers only after the top-level awaits (and only when not `LOAD_FAILED`), so an async error during start-up is not covered. Register them first. Verify: a child test that throws during start-up exits 0.
- [x] 3. A prompt-exit test for the hooks that now end when the event loop drains (`session-done.mjs`, `session-waiting.mjs`): when the board answers at once, the hook exits in under 1 s. Verify: the test fails if a ref'd timer is left behind.
- [x] 4. A step-cost race test with two spawned processes (not only the injected interleaving) that fails on a rename-based steal and passes on the directory lock. Verify: run it against the Slice 78 rename design (from git) and see it fail.

**Verify:** `npm test` and the plugin node tests pass; each new test fails on the code it guards against.

No outside wait.

**Built:** each late-throw test fails with its script's handlers removed (checked one script at a time for the two hooks); the start-up test (a loader hook delays the `cap-reading.mjs` import while a timer throws) fails on the old handler position and passes on the new one; the prompt-exit test fails with a 5 s ref'd timer added to `session-waiting.mjs`; the three-process race test (one hook slowed at its rename) fails 3 of 3 runs on the Slice 78 rename design (`37be2ae^`) and passes on the directory lock. Guarded code is restored after each check.

**Not acted on (kept as decided):** the handlers swallow every error silently (fail-open rule, CLAUDE.md *Reporters fail open*); the hung-board tests' wall-clock bounds (about 10 s) stay unless they flake; the import-list spacing nit.

#### From review

- review read: `reviews/slice-85-high.md` findings 5/5 "the three-process race test can pass vacuously."
- review read: `reviews/slice-85-medium.md` findings 6/6 "Shared start only 400 ms away."
- High: #1 (important, race test could pass vacuously) fixed; #3 (`ms < 2000` bound) fixed. The high file has no Outcome section; #2, #4, #5 are the skips below.
- Medium: #1 (start-window flake) fixed by a barrier start; #2 (bound and spacing text) fixed. #3 to #6 are the skips below.
- Skipped #2 (`reviews/slice-85-high.md`): "15 rounds is slow." - nit, caller chose to skip.
- Skipped #4 (`reviews/slice-85-high.md`): "the start-up throw test relies on timing and `module.register` behaviour." - nit, caller chose to skip.
- Skipped #5 (`reviews/slice-85-high.md`): "the late-throw test asserts only the exit code, and the fake board is not closed in `finally`." - nit, caller chose to skip.
- Skipped #3 (`reviews/slice-85-medium.md`): "One test covers both hooks and checks only the exit code." - nit, caller chose to skip.
- Skipped #4 (`reviews/slice-85-medium.md`): "Start-up throw test depends on timing and loader-hook behaviour." - nit, caller chose to skip.
- Skipped #5 (`reviews/slice-85-medium.md`): "Handlers registered early now swallow start-up errors silently." - nit, caller chose to skip.
- Skipped #6 (`reviews/slice-85-medium.md`): "The SLOW `fs.renameSync` patch is inert on the current directory-lock design (no rename call)." - nit, caller chose to skip.
- Check pass skipped #1 (`D:/agent-progress-board-worktrees/reviews/slice-85-check.md`, important, flake risk): "Bound cut to 1 s on a whole child process; slow host fails with no leak." - skipped because a 2 s bound would let a 1.5 s ref'd timer pass, which is the thing the test must catch.
- Check pass skipped #2 (`reviews/slice-85-check.md`): "`result.stderr === ''` fails on any unrelated node warning or NODE_OPTIONS preload (children inherit process.env)." - nit, caller chose to skip.
- Check pass skipped #3 (`reviews/slice-85-check.md`): "Barrier gives up after 20 s silently; the test then passes without a race (ready files all exist by then)." - nit, caller chose to skip.
- Check pass skipped #4 (`reviews/slice-85-check.md`): "board.server.close() not in try/finally; a rejected runNode leaves the server open." - nit, caller chose to skip.
- Check pass skipped #5 (`reviews/slice-85-check.md`): "plugin/scripts/step-cost.test.mjs:575, nit (already skipped as #6 in the medium review)." - nit, caller chose to skip.
