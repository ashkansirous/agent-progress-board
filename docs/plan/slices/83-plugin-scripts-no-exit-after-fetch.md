# Slice 83 — Plugin scripts end without process.exit after a fetch

*Planned.*

*Plan cleanup check 2026-12-03: keep open, nothing built. origin/main (de7abf2) still has `.finally(() => process.exit(0))` at `report-progress.mjs:875`, `report-fix.mjs:116`, `usage-tick.mjs:681` (plus a direct-run guard at `:67`), `hooks/session-done.mjs:429`, `hooks/session-waiting.mjs:132`. Only `optimise.mjs` was fixed (Slice 81). All four work items are open and are this slice's own work; no outside waits.*

**Product:** Shared (plugin)

**Touches:** `plugin/scripts/report-progress.mjs`, `plugin/scripts/report-fix.mjs`, `plugin/scripts/usage-tick.mjs`, `plugin/scripts/hooks/session-done.mjs`, `plugin/scripts/hooks/session-waiting.mjs` and their tests.

**Found:** Slice 81 high review, finding 1: the same fetch-then-`process.exit(0)` pattern that crashed the optimiser script (libuv assertion, exit 3221226505, under load on Windows) is still in these five scripts, so under load they can break their fail-open exit 0.

**Work:**
- [ ] Replace each `.finally(() => process.exit(0))` with setting `process.exitCode = 0` and letting the loop drain, as Slice 81 did in `plugin/scripts/optimiser/optimise.mjs`.
- [ ] Keep the fail-open contract: exit 0, swallow errors, short timeout.
- [ ] Check that a hung request cannot hold the process past its timeout (no ref'd handle outlives the abort timeout).
- [ ] A test per script that its child process exits 0.

**Verify:** the five scripts' tests pass; no `process.exit(` remains in their direct-invocation blocks.
