# Slice 78 — Close the stealIfStale race in the step-cost lock (low)

*In progress (wave 2026-12-03), draft PR.*

**Product:** Shared (plugin)

**Touches:** `plugin/scripts/step-cost.mjs` (`stealIfStale`, `takeLock`), `plugin/scripts/step-cost.test.mjs`

Origin: [Slice 65](65-step-and-cost-follow-ups.md) 6c. `stealIfStale` stats the stale lock twice then renames it; a hook can replace the lock between the second `statSync` and `renameSync`, so the rename moves the fresh lock. Narrowed, not closed; no failure path shown, severity low.

## Work

- [ ] 1. Replace stat-then-rename with a primitive that cannot move a fresh lock: take the lock as a directory (`mkdirSync` is atomic) with the staleness check on it, or rename to a unique name, re-read owner token and mtime from the moved file, and put it back only create-exclusive. Choose one and say why in the slice.
- [ ] 2. Test: a lock replaced between the two checks is left alone (inject a hook between them).

## Decisions (wave, 2026-12-03)

- Item 1 uses **rename to a unique name, re-check the moved file, put it back create-exclusive**, not a directory lock: a directory lock would change the lock's shape, so `removeCostFiles` (`plugin/scripts/hooks/hook-input.mjs`, a plain `rmSync`), `releaseLock`, `plugin/CLAUDE.md` line 57 and every existing lock test (they write a lock file) would all change. The rename route stays inside `step-cost.mjs` and its test.
- The test seam is an optional hook parameter on `stealIfStale` (called between the checks and the rename), passed through `takeLock` only in tests; the production path passes none.

No outside wait.
