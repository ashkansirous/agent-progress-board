### Slice 66 — An empty status table must not close doc-synced items

*Planned 2026-11-26 by plan cleanup (moved from Slice 64 item 3).*

**Product:** agent-progress-board.

**Touches:** `plugin/scripts/sync-docs.mjs` (`scanPlan`, `hasEmptyStatusTable`, the snapshot builder near the
"status table empty" notice), `plugin/scripts/sync-docs.test.mjs`

*In progress (wave 2026-12-02), draft PR.*

**Migrations:** none.

## Decisions (coordinator, 2026-12-02, from the premise check)

1. An empty status table (header only, or no open rows) is not an empty plan: the snapshot is still built from everything else the documents hold (the `slices-done.md` rows from `doneText`, the slice files), exactly as with open rows. A slice that left the table for `slices-done.md` becomes done, not closed.
2. A snapshot that would hold zero items while `docs/plan/slices/` has slice files is never sent: sync-docs prints one skip line naming the reason and exits 0 (fail open). A zero-item snapshot is sent only when the repo has no slice files and no done rows.
3. The `list_synced` read in item 1 is replaced by these two rules (the night of 2026-11-25 closed items that the documents still held); the test pins both.

## Why

When plan.md's status table has no open rows (the last row moved to `docs/plan/notes/slices-done.md`), `sync-docs.mjs`
sends an empty snapshot and the board closes the project's doc-synced items (night 2026-11-25-1729: closed 73, created
72, then closed 84 / created 71 earlier). Moved here from Slice 64 item 3 by plan cleanup 2026-11-26; the code still
does this on `origin/main`.

## Work

- [ ] **1.** An empty table with slice files present must not close the doc-synced items. Read what was closed with
  `list_synced` first, so the real rule (when an empty snapshot is right) is known.
- [ ] **2.** Test: an empty table closes nothing.

## Verify

- A sync-docs test with a header-only table sends no closing snapshot.
