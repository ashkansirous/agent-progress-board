# Slice 81 — Optimiser script test: a child node process crashes under load (exit 3221226505)

*In progress (wave 2026-12-03), draft PR.*

**Product:** Shared (plugin)

**Touches:** `plugin/scripts/optimiser/optimise.test.mjs`, `plugin/scripts/optimiser/optimise.mjs` (read first).

**Found:** plan cleanup check 2026-12-03, Watch line "Slice 75 item 4 / Slice 65 8a". In 2 of 3 rounds of `npm test` run beside a full `npm run test:e2e`, `plugin/scripts/optimiser/optimise.test.mjs:327` ("a project of the config list with no runs in the window gets its open finding cards closed") failed: the spawned script (`runNode(SCRIPT, ...)`) exited `3221226505` (0xC0000409, a Windows fast-fail of the child process), expected 0. Alone, `npm test` (3 rounds, each beside a second `npm test`) passed 703/703 and e2e (2 clean rounds) 428 passed.

**Work:**
- [ ] Reproduce under load (e2e plus `npm test` side by side); capture the child's stderr (the test drops it) and the Windows event for 0xC0000409.
- [ ] Name the cause (the script, a fake-board socket close, or Node itself) and fix it, or make the test retry only that spawn with the stderr in the failure message.
- [ ] Say in the slice whether the earlier one-off vitest and `active.spec` failures share this cause.
