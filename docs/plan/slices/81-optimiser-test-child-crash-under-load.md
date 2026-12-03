# Slice 81 — Optimiser script test: a child node process crashes under load (exit 3221226505)

*Built 2026-12-03, merged as PR #287 (81e2241). Proven by 0 crashes in 96 runs of the 8-parallel-loop repro; no device involved.*

**Product:** Shared (plugin)

**Touches:** `plugin/scripts/optimiser/optimise.test.mjs`, `plugin/scripts/optimiser/optimise.mjs` (read first).

**Found:** plan cleanup check 2026-12-03, Watch line "Slice 75 item 4 / Slice 65 8a". In 2 of 3 rounds of `npm test` run beside a full `npm run test:e2e`, `plugin/scripts/optimiser/optimise.test.mjs:327` ("a project of the config list with no runs in the window gets its open finding cards closed") failed: the spawned script (`runNode(SCRIPT, ...)`) exited `3221226505` (0xC0000409, a Windows fast-fail of the child process), expected 0. Alone, `npm test` (3 rounds, each beside a second `npm test`) passed 703/703 and e2e (2 clean rounds) 428 passed.

**Work:**
- [x] Reproduced: 8 parallel loops of the one test gave about 8% crashes (4 of 48, then more), no e2e needed. The child's stderr: `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), file src\win\async.c, line 76` (a libuv assertion, hence 0xC0000409). The test's failure message now carries the exit code and stderr.
- [x] Cause: the script (`optimise.mjs`) called `process.exit` 100 ms after `main` ended, while fetch's handles were still closing; under load 100 ms is not enough. Fix: no `process.exit`, set `process.exitCode` and let the loop drain. After the fix 0 crashes in 96 runs of the same loop.
- [x] The earlier one-off vitest and `active.spec` failures: not shown to share this cause (they do not spawn this script; the other `process.exit(0)` scripts in `plugin/scripts/` use the same pattern and are left as found). Follow-up: [Slice 83](83-plugin-scripts-no-exit-after-fetch.md) (the same fetch-then-`process.exit(0)` pattern in `plugin/scripts/report-progress.mjs`, `report-fix.mjs`, `usage-tick.mjs`, `hooks/session-done.mjs`, `hooks/session-waiting.mjs`).

**Changed while building:** `plugin/scripts/optimiser/optimise.mjs` now sets `process.exitCode` and lets the loop drain, instead of `process.exit` after 100 ms (libuv `UV_HANDLE_CLOSING` assertion, exit 3221226505, about 8% of runs under 8 parallel loops, 0 in 96 after). The failure message of the test at `optimise.test.mjs:335` shows the exit code and stderr.

## Review

- Findings files: `reviews/slice-81-high.md` (5 findings: 1 pre-existing and out of scope, 4 nits) and `reviews/slice-81-medium.md` (3 nits). None acted on.
- review read: reviews/slice-81-high.md findings 5/5 "The same fetch-then-`process.exit(0)` pattern is still in the other scripts"
- review read: reviews/slice-81-medium.md findings 3/3 "with no process.exit the script ends only when the event loop drains"

*From review:*
- #1 of the high file (pre-existing, out of scope): moved to the follow-up slice named above, not fixed here.
- Skipped #2 (`reviews/slice-81-high.md`): "names no slice, so it can be lost" - reconstructed: the follow-up line in Work now says a new planned slice is numbered in the index pass.
- Skipped #3 (`reviews/slice-81-high.md`): "asserted, not tested" - reconstructed: nit, not acted on in this slice.
- Skipped #4 (`reviews/slice-81-high.md`): "No regression test guards the fix" - reconstructed: nit, not acted on; the crash is probabilistic.
- Skipped #5 (`reviews/slice-81-high.md`): "Only one assertion carries the exit code" - reconstructed: nit, not acted on in this slice.
- Skipped #1 (`reviews/slice-81-medium.md`): "no bound on exit time now" - reconstructed: nit (unconfirmed), not acted on.
- Skipped #2 (`reviews/slice-81-medium.md`): "the catch can itself reject" - reconstructed: nit, very unlikely, not acted on.
- Skipped #3 (`reviews/slice-81-medium.md`): "no guard against re-adding process.exit" - reconstructed: nit, not acted on.

#### For CLAUDE.md (lifted 2026-12-03)

- Plugin scripts end by setting `process.exitCode`, never `process.exit` after a fetch: on Windows an exit while fetch's handles close trips a libuv assertion (exit 3221226505). `plugin/scripts/optimiser/optimise.mjs` is the fixed one (Slice 81: docs/plan/slices/81-optimiser-test-child-crash-under-load.md).

#### Not yet verified

- None beyond the 96-run repro; the other plugin scripts still call `process.exit` (follow-up: Slice 83).
