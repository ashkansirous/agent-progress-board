# Slice 83 — Plugin scripts end without process.exit after a fetch

*Built 2026-12-03, merged as PR #290 (merge commit c2eaecc, 2026-12-03). Lint, typecheck, vitest (61 files, 1263 tests) and the node plugin tests (707 pass) were green after two fix rounds.*

*Plan cleanup check 2026-12-03 night (23:xx, supersedes the note below): close. All four work items are built and ticked; origin/main 3656c7d has no `process.exit` after a fetch in the five scripts (`git grep process.exit origin/main -- plugin`: only `session-identity.mjs:26`, no fetch, noted below, and test stubs). No outside waits. `plugin/CLAUDE.md:63` still says "the other scripts are Slice 83" (stale, for the index pass to fix).*

*Earlier note (superseded, it was written before the build; ignore): keep open, nothing built. origin/main (de7abf2) still has `.finally(() => process.exit(0))` at `report-progress.mjs:875`, `report-fix.mjs:116`, `usage-tick.mjs:681` (plus a direct-run guard at `:67`), `hooks/session-done.mjs:429`, `hooks/session-waiting.mjs:132`. Only `optimise.mjs` was fixed (Slice 81). All four work items are open and are this slice's own work; no outside waits.*

**Product:** Shared (plugin)

**Touches:** `plugin/scripts/report-progress.mjs`, `plugin/scripts/report-fix.mjs`, `plugin/scripts/usage-tick.mjs`, `plugin/scripts/hooks/session-done.mjs`, `plugin/scripts/hooks/session-waiting.mjs` and their tests.

**Found:** Slice 81 high review, finding 1: the same fetch-then-`process.exit(0)` pattern that crashed the optimiser script (libuv assertion, exit 3221226505, under load on Windows) is still in these five scripts, so under load they can break their fail-open exit 0.

**Work:**
- [x] Replace each `.finally(() => process.exit(0))` with setting `process.exitCode = 0` and letting the loop drain, as Slice 81 did in `plugin/scripts/optimiser/optimise.mjs`.
- [x] Keep the fail-open contract: exit 0, swallow errors, short timeout.
- [x] Check that a hung request cannot hold the process past its timeout (no ref'd handle outlives the abort timeout). Hung-board child-process tests exist for all five scripts.
- [x] A test per script that its child process exits 0: `report-progress.test.mjs` and `hooks.test.mjs` (local fake board, request received), `usage-tick.test.mjs` (cloud-home test, report received), `report-fix.test.mjs` (stubbed `gh`, local fake board, `report_fix` received).

**Verify:** the five scripts' tests pass; no `process.exit(` remains in their direct-invocation blocks.

*Changed while building:* the `report-fix` child-process test first used `process.execPath` as `gh`, so it never reached a fetch; it now uses a stubbed `gh` and a local fake board and asserts the `report_fix` request. Hung-board child-process tests were added for all five scripts.

*From review:*
- review read: D:/agent-progress-board-worktrees/reviews/slice-83-high.md findings 6/6 "The new child-process test never reaches a fetch, so it passes with the old"
- review read: D:/agent-progress-board-worktrees/reviews/slice-83-medium.md findings 4/4 "Hooks now rely on the event loop draining."
- High #1, #3, #5 and medium #1, #3: fixed (marked Fixed in each file's Outcome).
- High #2 (uncaught exception after `exitCode = 0` could exit non-zero): fixed. Each of the five direct-invocation blocks sets `uncaughtException` / `unhandledRejection` handlers that set `process.exitCode = 0`; `report-progress.test.mjs` has a child test with a late throw (fails without the fix).
- High #4 (usage-tick load-failure branch untested): fixed as a test gap: `usage-tick.test.mjs` runs a copy of the scripts without `cap-reading.mjs` with `--run` and asserts exit 0 and nothing sent.
- Skipped #4 (`reviews/slice-83-medium.md`): "The gh stub is a node `--require` preload via NODE_OPTIONS, keyed on argv[1] basename 'pr', and itself uses process.exit(0)." - a single-file stub cannot be `AGENT_BOARD_GH` on Windows (`execFile` cannot run a `.cmd`), so the preload is the portable form; paths are quoted and the stub lives in a temp folder.
- High #6 (`session-identity.mjs` keeps `process.exit(0)`, no fetch, pre-existing, "No change needed in this slice") and medium #2 (reviewer: "likely not a defect", no action): no code change; the reviewer's own text says none is needed.