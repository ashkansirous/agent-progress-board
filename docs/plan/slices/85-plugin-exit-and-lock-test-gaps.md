# Slice 85 — Plugin scripts: tests that prove Slices 83 and 84 (low)

*In progress (wave 2026-12-03), draft PR.*

**Product:** Shared (plugin)

**Touches:** `plugin/scripts/usage-tick.mjs` (start-up handlers), `plugin/scripts/hooks/hooks.test.mjs`, `plugin/scripts/report-fix.test.mjs`, `plugin/scripts/usage-tick.test.mjs`, `plugin/scripts/step-cost.test.mjs`.

**Found:** feedback loop 2026-12-03-2238 ([note](../notes/2026-12-03-2238-feedback-loop.md)). Slice 83's check pass (`slice-83-check-medium.md`, five nits) and its fix rounds left these out of the slice file; Slice 84's record says its race test fails on the old design only by shape, not by a real race.

**Work:**
- [x] 1. A late-throw child test for each script that got the `uncaughtException`/`unhandledRejection` handlers in Slice 83 (`report-fix.mjs`, `usage-tick.mjs`, `hooks/session-done.mjs`, `hooks/session-waiting.mjs`); today only `report-progress.mjs` has one. Verify: each test fails when its handler is removed.
- [x] 2. `usage-tick.mjs` registers its handlers only after the top-level awaits (and only when not `LOAD_FAILED`), so an async error during start-up is not covered. Register them first. Verify: a child test that throws during start-up exits 0.
- [x] 3. A prompt-exit test for the hooks that now end when the event loop drains (`session-done.mjs`, `session-waiting.mjs`): when the board answers at once, the hook exits in under 2 s. Verify: the test fails if a ref'd timer is left behind.
- [x] 4. A step-cost race test with two spawned processes (not only the injected interleaving) that fails on a rename-based steal and passes on the directory lock. Verify: run it against the Slice 78 rename design (from git) and see it fail.

**Verify:** `npm test` and the plugin node tests pass; each new test fails on the code it guards against.

No outside wait.

**Built:** each late-throw test fails with its script's handlers removed (checked one script at a time for the two hooks); the start-up test (a loader hook delays the `cap-reading.mjs` import while a timer throws) fails on the old handler position and passes on the new one; the prompt-exit test fails with a 5 s ref'd timer added to `session-waiting.mjs`; the three-process race test (one hook slowed at its rename) fails 3 of 3 runs on the Slice 78 rename design (`37be2ae^`) and passes on the directory lock. Guarded code is restored after each check.

**Not acted on (kept as decided):** the handlers swallow every error silently (fail-open rule, CLAUDE.md *Reporters fail open*); the hung-board tests' wall-clock bounds (about 10 s) stay unless they flake; the import-list spacing nit.
