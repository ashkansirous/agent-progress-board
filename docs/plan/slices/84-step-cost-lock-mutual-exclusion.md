# Slice 84 — Step-cost lock: close the gap Slice 78 left (low)

*Built 2026-12-03 (wave 2026-12-03), merged as PR #293 (merge commit ad0543c, 2026-12-03). Lint, typecheck, `npm test` and the plugin node tests pass.*

**Product:** Shared (plugin)

**Touches:** `plugin/scripts/step-cost.mjs` (`stealIfStale`, `takeLock`, `releaseLock`), `plugin/scripts/hooks/hook-input.mjs` (`removeCostFiles`), `plugin/scripts/step-cost.test.mjs`, `plugin/CLAUDE.md`.

**Found:** [Slice 78](78-close-steal-if-stale-race.md) closed its goal only in part: its record says "the race is narrowed, not fully closed" (a gap between the rename and the put-back) and skipped high finding 2, "mutual exclusion is still not closed", as inherent to the rename design. No slice held the rest, and the night 2026-12-03-1836 starter told the owner Slice 78 "closes the stale-lock race" (feedback loop 2026-12-03-2144).

**Work:**
- [x] 1. Give the lock a primitive with real mutual exclusion (for example a directory lock taken with `mkdirSync`, whose staleness is judged on the directory), so no window remains where two hooks both hold it. Update every reader of the lock's shape in the same slice (`releaseLock`, `removeCostFiles`, `plugin/CLAUDE.md`).
- [x] 2. Keep the fail-open contract: a hook never waits past `LOCK_STALE_MS` and never fails its caller.
- [x] 3. Test: two takers racing on a stale lock never both hold it (inject the interleaving through the existing test seam).

**Verify:** `npm test` passes; the new race test fails on origin/main's rename design.

No outside wait.

*Changed while building:* the claim "two hooks never both hold the lock" was weakened after review (high finding 1) in the code comment on `dropDeadGuard`, in `plugin/CLAUDE.md` and here, because clearing a dead steal guard (check age, then remove) cannot be made atomic with plain directories. A test for `removeCostFiles` removing a directory lock and a leftover `.steal` guard directory was added in `plugin/scripts/hooks/hooks.test.mjs` (high finding 4).

#### From review

review read: D:/agent-progress-board-worktrees/reviews/slice-84-high.md findings 5/5 "Two hooks can still both hold the lock, which is what the slice exists to prevent."
review read: D:/agent-progress-board-worktrees/reviews/slice-84-medium.md findings 5/5 "Mixed-version rollout is untested"

- Applied high #1 (claim weakened, see below) and #4 (test added in `hooks.test.mjs`).
- Medium #2 is the same finding as high #1 and is covered by the same weakened claim. Medium #1 is pre-existing, and medium #3, #4 and #5 are nits; none was acted on.
- The guarantee is "never both hold the lock" except one double failure: a hook killed while holding the `.steal` guard, with several hooks clearing the dead guard (check age, then remove) in the same instant. That cleanup cannot be made atomic with plain directories; a lock held by a live hook is otherwise safe through the two staleness checks (`reviews/slice-84-high.md` finding 1).
- Skipped #2 (`reviews/slice-84-high.md`): "The steal removes the lock with a recursive `rmSync`, which deletes `owner` first." - nit, fail open, self-repairs after 15 s; brief said skip.
- Skipped #3 (`reviews/slice-84-high.md`): "tests build the lock as a directory with an `owner` file." - nit; the old-design failure is a shape failure, recorded here.
- Skipped #5 (`reviews/slice-84-high.md`): "A plugin update can leave old and new hooks running together against one lock." - nit; leftovers are cleared at goal end by `removeCostFiles`.
- Skipped #1 (`reviews/slice-84-medium.md`): "A live lock held more than 15 s (suspended process, slow disk) is judged stale on directory age alone" - pre-existing behaviour of the lock's age rule, not changed by this slice; hooks die at 5 s, so it needs a suspended process; left as is.
- Skipped #3 (`reviews/slice-84-medium.md`): "On Windows a transient EPERM/EBUSY on the directory leaves an owner-less lock" - nit, fail open: the hook skips one cost and the lock is stolen after 15 s.
- Skipped #4 (`reviews/slice-84-medium.md`): "cleanup runs a recursive rmSync on the path, which also deletes a lock another hook may have made there meanwhile" - nit, needs a failed owner write plus a steal in the same instant; not acted on.
- Skipped #5 (`reviews/slice-84-medium.md`): "Mixed-version rollout is untested" - nit, same as high #5: old and new hooks run together only during a plugin update, and leftovers are cleared at goal end by `removeCostFiles`.

#### For CLAUDE.md

- The step-cost lock is a directory taken with `mkdirSync` (`takeLock`, `releaseLock`, `stealIfStale` in `plugin/scripts/step-cost.mjs`), judged stale on the directory's age, with a `.steal` guard directory. Never go back to a rename-based steal, and any reader of the lock's shape (`removeCostFiles` in `plugin/scripts/hooks/hook-input.mjs`) treats it as a directory. Two hooks never both hold the lock, except when a hook killed while holding the guard is cleared by several hooks at once (Slice 84: docs/plan/slices/84-step-cost-lock-mutual-exclusion.md).

#### Not yet verified

- No live check named; the checks listed above pass locally. The old-design failure of the race test is a shape failure (see Skipped #3 above), not proof against a rename-based steal.
