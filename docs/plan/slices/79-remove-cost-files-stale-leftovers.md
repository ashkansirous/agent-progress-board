# Slice 79 — removeCostFiles leaves .stale- files (low)

*Built 2026-12-03, merged as PR #278 (420ffca).*

**Product:** Shared (plugin)

**Migrations:** none.

**Touches:** `plugin/scripts/hooks/hook-input.mjs` (`removeCostFiles`), `plugin/scripts/hooks/hooks.test.mjs`

Origin: finding 5 of the high review of [Slice 78](78-close-steal-if-stale-race.md) (`reviews/slice-78-high.md`, "leftover `.stale-` file never cleaned"). `stealIfStale` renames a stale step-cost lock to `<lock>.stale-<token>` before re-checking it; a hook killed between that rename and the remove leaves the `.stale-` file behind, and `removeCostFiles` (a plain `rmSync` of the lock) never deletes it. Pre-existing from the rename design, tiny, no failure path shown.

## Work

- [x] 1. `removeCostFiles` also removes the session's `<lock>.stale-*` files when it cleans the cost files.
- [x] 2. Test: a leftover `.stale-` file beside the lock is gone after `removeCostFiles`, and an unrelated file in the folder is left alone.

## Decisions

- The match is a prefix on `<safe>.cost.lock.stale-`, so a longer session id (`sess-10`) is not hit by `sess-1`. Read errors are swallowed like the rest of `removeCostFiles`.

No outside wait.

## Built

`removeCostFiles` (`plugin/scripts/hooks/hook-input.mjs`) now also removes `<safe>.cost.lock.stale-*` by that prefix, errors swallowed. The test in `plugin/scripts/hooks/hooks.test.mjs` runs through `removeGoal` and covers: `sess-1` stale file removed, `sess-10` stale file kept, `unrelated.txt` kept.

Tests: `hooks.test.mjs` 142 passing; lint and typecheck clean. Full run-checks (2026-12-03 19:14Z): lint, typecheck and `npm test` pass (Vitest 61 files / 1262 tests; plugin `node --test` 703 passed).

## Review

Findings files: `reviews/slice-79-high.md` and `reviews/slice-79-medium.md`. No blocking findings in either; nothing needed a fix round.

*From review:*

review read: reviews/slice-79-high.md findings 4/4 "the session-end cleanup still leaves temp files of a killed `writeJson`"
review read: reviews/slice-79-medium.md findings 3/3 "the `.stale-` leftover is only removed at session end"

- Skipped #1 (`reviews/slice-79-high.md`): "the session-end cleanup still leaves temp files of a killed `writeJson`" - pre-existing low, not caused by this slice and a different leftover; reconstructed.
- Skipped #2 (`reviews/slice-79-high.md`): "can delete a file a live hook is mid-way through using" - nit; the same cleanup already deletes the live lock, so no new risk; reconstructed.
- Skipped #3 (`reviews/slice-79-high.md`): "does not check the other cost files still go" - test-gap nit, the slice's own test covers the stale file and the kept files; reconstructed.
- Finding 4 of the high review and finding 3 of the medium review were about this slice file still saying in progress: done by this update.
- Skipped #1 (`reviews/slice-79-medium.md`): "only removed at session end" - nit; cleanup at session end is the slice's scope; reconstructed.
- Skipped #2 (`reviews/slice-79-medium.md`): "literal in two files" - nit, the duplicated `.stale-` literal is left as is; reconstructed.

#### For CLAUDE.md

None.

#### Not yet verified

None.
