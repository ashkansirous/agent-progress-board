# Slice 79 — removeCostFiles leaves .stale- files (low)

*In progress (wave 2026-12-03), draft PR.*

**Product:** Shared (plugin)

**Migrations:** none.

**Touches:** `plugin/scripts/hooks/hook-input.mjs` (`removeCostFiles`), `plugin/scripts/hooks/hooks.test.mjs`

Origin: finding 5 of the high review of [Slice 78](78-close-steal-if-stale-race.md) (`reviews/slice-78-high.md`, "leftover `.stale-` file never cleaned"). `stealIfStale` renames a stale step-cost lock to `<lock>.stale-<token>` before re-checking it; a hook killed between that rename and the remove leaves the `.stale-` file behind, and `removeCostFiles` (a plain `rmSync` of the lock) never deletes it. Pre-existing from the rename design, tiny, no failure path shown.

## Work

- [ ] 1. `removeCostFiles` also removes the session's `<lock>.stale-*` files when it cleans the cost files.
- [ ] 2. Test: a leftover `.stale-` file beside the lock is gone after `removeCostFiles`, and an unrelated file in the folder is left alone.

## Decisions

None yet.

No outside wait.

#### Not yet verified

None.
