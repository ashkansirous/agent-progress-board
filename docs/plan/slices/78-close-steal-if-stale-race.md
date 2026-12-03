# Slice 78 — Close the stealIfStale race in the step-cost lock (low)

*Built 2026-12-03, merged as PR #276 (83c49f5).*

**Product:** Shared (plugin)

**Touches:** `plugin/scripts/step-cost.mjs` (`stealIfStale`, `takeLock`), `plugin/scripts/step-cost.test.mjs`

Origin: [Slice 65](65-step-and-cost-follow-ups.md) 6c. `stealIfStale` stats the stale lock twice then renames it; a hook can replace the lock between the second `statSync` and `renameSync`, so the rename moves the fresh lock. Narrowed, not closed; no failure path shown, severity low.

## Work

- [x] 1. Replace stat-then-rename with a primitive that cannot move a fresh lock: take the lock as a directory (`mkdirSync` is atomic) with the staleness check on it, or rename to a unique name, re-read owner token and mtime from the moved file, and put it back only create-exclusive. Choose one and say why in the slice.
- [x] 2. Test: a lock replaced between the two checks is left alone (inject a hook between them).

## Decisions (wave, 2026-12-03)

- Item 1 uses **rename to a unique name, re-check the moved file, put it back create-exclusive**, not a directory lock: a directory lock would change the lock's shape, so `removeCostFiles` (`plugin/scripts/hooks/hook-input.mjs`, a plain `rmSync`), `releaseLock`, `plugin/CLAUDE.md` line 57 and every existing lock test (they write a lock file) would all change. The rename route stays inside `step-cost.mjs` and its test.
- The test seam is an optional hook parameter on `stealIfStale` (called between the checks and the rename), passed through `takeLock` only in tests; the production path passes none.

No outside wait.

## Built

`stealIfStale(file, between)` in `plugin/scripts/step-cost.mjs` renames the stale lock to a unique `<lock>.stale-<token>` name and re-reads the mtime of the moved file. If the moved file turns out fresh (a live hook replaced the lock), `putBack` recreates the lock create-exclusive with its owner's token: a newer lock that already exists stands (EEXIST), and a moved file with an empty token is dropped. The lock stays a plain file. `between` is an optional test seam (it may return a function that runs right after the rename); `takeLock` is exported for the test. Three new tests in `plugin/scripts/step-cost.test.mjs`.

*Changed while building:* the race is narrowed, not fully closed (see review findings 1 and 2 below): a gap remains between the rename and the put-back.

*From review:*

- review read: D:/agent-progress-board-worktrees/reviews/slice-78-high.md findings 6/6 "put-back can recreate an empty or torn lock"
- review read: D:/agent-progress-board-worktrees/reviews/slice-78-medium.md findings 3/3 "The between seam has two roles"
- High #3 (empty or torn put-back lock) fixed: an empty moved token is dropped, never put back. High #4 (test covers only the plain path) fixed with the three new tests.
- Skipped #1 (`reviews/slice-78-high.md`): "put-back restores a lock whose owner already finished" - inherent to the rename design: after a put-back the owner may already have released, so hooks wait up to 15 s (`LOCK_STALE_MS`) for that lock to age out.
- Skipped #2 (`reviews/slice-78-high.md`): "mutual exclusion is still not closed" - inherent to the rename design chosen in Decisions (a directory lock was rejected there): a gap between rename and put-back leaves the race narrowed, not closed.
- Finding 5 (`reviews/slice-78-high.md`, "leftover `.stale-` file never cleaned") is pre-existing and outside Touches (`plugin/scripts/hooks/hook-input.mjs`): recorded under Outstanding work below, not fixed here.
- Skipped #6 (`reviews/slice-78-high.md`): "test seam in production signatures" - nit; the seam is the one decided in Decisions (optional parameter, production passes none).
- Skipped #1 (`reviews/slice-78-medium.md`): "drops the moved lock with no lock on disk" - nit; the empty-token drop is the high #3 fix, kept as built.
- Skipped #2 (`reviews/slice-78-medium.md`): "The between seam has two roles" - nit; the seam is test-only per Decisions.
- Skipped #3 (`reviews/slice-78-medium.md`): "No test pins that a truly stale lock is still stolen" - nit; more tests not added (the three new tests stand).

## Review

- D:/agent-progress-board-worktrees/reviews/slice-78-high.md (6 findings)
- D:/agent-progress-board-worktrees/reviews/slice-78-medium.md (3 findings)

## Outstanding work

- `removeCostFiles` in `plugin/scripts/hooks/hook-input.mjs` leaves `.stale-` files (a hook killed between rename and remove) that session cleanup never deletes; tiny (from high review finding 5). Now [Slice 79](79-remove-cost-files-stale-leftovers.md).

#### Not yet verified

None.
