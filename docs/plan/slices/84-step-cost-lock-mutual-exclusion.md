# Slice 84 — Step-cost lock: close the gap Slice 78 left (low)

*Planned (feedback loop, night 2026-12-03-2144).*

**Product:** Shared (plugin)

**Touches:** `plugin/scripts/step-cost.mjs` (`stealIfStale`, `takeLock`, `releaseLock`), `plugin/scripts/hooks/hook-input.mjs` (`removeCostFiles`), `plugin/scripts/step-cost.test.mjs`, `plugin/CLAUDE.md`.

**Found:** [Slice 78](78-close-steal-if-stale-race.md) closed its goal only in part: its record says "the race is narrowed, not fully closed" (a gap between the rename and the put-back) and skipped high finding 2, "mutual exclusion is still not closed", as inherent to the rename design. No slice held the rest, and the night 2026-12-03-1836 starter told the owner Slice 78 "closes the stale-lock race" (feedback loop 2026-12-03-2144).

**Work:**
- [ ] 1. Give the lock a primitive with real mutual exclusion (for example a directory lock taken with `mkdirSync`, whose staleness is judged on the directory), so no window remains where two hooks both hold it. Update every reader of the lock's shape in the same slice (`releaseLock`, `removeCostFiles`, `plugin/CLAUDE.md`).
- [ ] 2. Keep the fail-open contract: a hook never waits past `LOCK_STALE_MS` and never fails its caller.
- [ ] 3. Test: two takers racing on a stale lock never both hold it (inject the interleaving through the existing test seam).

**Verify:** `npm test` passes; the new race test fails on origin/main's rename design.

No outside wait.
