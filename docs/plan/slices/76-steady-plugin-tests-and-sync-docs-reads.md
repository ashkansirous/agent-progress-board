# Slice 76 — Steady plugin tests and sync-docs reads under load

*Planned 2026-12-02 (plan cleanup); not built.*

**Product:** agent-progress-board.

**Touches:** `plugin/scripts/report-progress.mjs`, `plugin/scripts/report-progress.test.mjs`, `plugin/scripts/hooks/hooks.test.mjs`, `plugin/scripts/hooks/hook-input.mjs`, `plugin/scripts/sync-docs.mjs`, `plugin/scripts/sync-docs.test.mjs`.

## Why

Under host load (parallel worktree suites, night waves) three things failed on 2026-12-02 and passed alone: two plugin tests and the sync-docs git read. Each time a short timeout fired before a slow process answered.

## Work items

1. `report-progress.test.mjs` "a git that fails (not a timeout) still reports under the folder name": the spawned CLI uses `GIT_SLUG_TIMEOUT_MS` (2000 ms, `report-progress.mjs:166`) and has no override, so a loaded host turns the fake git (a copy of node.exe) into a timeout. Add an env override read only by the CLI entry (default stays 2000), set it in the test, or make the fake git exit instantly. Seen 4 times (Slice 62 runs x3, Slice 74 run x1).
2. `hooks.test.mjs` failed at :539 (twice) and :525 (once) under parallel load, 140/140 alone. Not proven: the hook's `HOOK_TIMEOUT_MS` (2000 ms, `hook-input.mjs:14`) ends the call before the fake board's handler writes the goal file. Reproduce under load, prove the cause, then pass a longer timeout in the test env or wait on the board's write; never lengthen the real hook timeout.
3. `sync-docs` printed "could not read docs/plan/slices/<n>-*.md, nothing sent" for a different file each time and sent on rerun. Its git calls have 10 s each and a 30 s deadline (`GIT_CALL_TIMEOUT_MS`, `GIT_DEADLINE_MS`); not proven which fired. Log which (call timeout, deadline, or git error) in the stderr line, reproduce under load, then fix (retry once, or raise the deadline) keeping fail-open.

## Done when

The three tests/reads pass 20 times in a row while a second full `npm test` runs beside them; no real timeout in the hooks is lengthened.
