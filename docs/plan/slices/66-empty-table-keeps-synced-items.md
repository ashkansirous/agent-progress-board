### Slice 66 — An empty status table must not close doc-synced items

*Planned 2026-11-26 by plan cleanup (moved from Slice 64 item 3).*

**Product:** agent-progress-board.

**Touches:** `plugin/scripts/sync-docs.mjs` (`scanPlan`, `hasEmptyStatusTable`, the snapshot builder near the
"status table empty" notice), `plugin/scripts/sync-docs.test.mjs`

*Built 2026-12-02, merged as PR #236 (877dea6), not yet verified on a real doc sync.*

**Migrations:** none.

## Decisions (coordinator, 2026-12-02, from the premise check)

1. An empty status table (header only, or no open rows) is not an empty plan. What the snapshot holds is unchanged (done rows enter only as they do with open rows today: a done slice with counted checks; review pr-236-high #2, Decision rewritten 2026-12-02 by the coordinator).
2. One rule (rewritten 2026-12-02 after a second review strike on the skip, pr-236-medium #1): while `docs/plan/` has slice files (files named `NN-*.md`, not a template), sync-docs never sends a snapshot that holds zero items: it prints one skip line naming the reason, prints no "sending an empty snapshot" notice, and exits 0 (fail open); `--dry-run` prints the same skip. A snapshot that holds anything (an owner step, a built row with checks) is sent as usual, empty table or not: at wind-down the slices really left the table, so closing their cards is right, and an empty table that blocked every send would keep them open for ever. A zero-item snapshot is sent only when the repo has no slice files.
3. No `list_synced` read is needed: the night of 2026-11-25 sent zero-item snapshots (closed 73, then recreated 72 on the next run), which rule 2 stops; the tests pin rule 2 both ways.

## Why

When plan.md's status table has no open rows (the last row moved to `docs/plan/notes/slices-done.md`), `sync-docs.mjs`
sends an empty snapshot and the board closes the project's doc-synced items (night 2026-11-25-1729: closed 73, created
72, then closed 84 / created 71 earlier). Moved here from Slice 64 item 3 by plan cleanup 2026-11-26; the code still
does this on `origin/main`.

## Work

- [x] **1.** An empty table with slice files present must not close the doc-synced items. (Built without the
  `list_synced` read; Decision 3.)
- [x] **2.** Test: an empty table closes nothing.

## Verify

- A sync-docs test with a header-only table sends no closing snapshot.

*Changed while building:* `collect` in `plugin/scripts/sync-docs.mjs` skips a zero-item snapshot while slice files
exist (`isSliceFileName`: number above 0, optional letter, `-`, `.md`; `00-*` is the template). It prints one skip line,
no "sending an empty snapshot" notice, and exits 0; `--dry-run` prints the same skip. A snapshot holding anything is
sent, empty table or not (Decision 2, rewritten after a second review strike). With no slice files a zero-item
snapshot is still sent. Tests are in `plugin/scripts/sync-docs.test.mjs` (126). Checks: lint, typecheck, 1008 vitest and
590 plugin tests pass; `plugin/scripts/hooks/hooks.test.mjs:525` failed once and passed 140/140 alone (flaky, outside
this slice).

#### From review

*From review:* read `reviews/pr-236-high.md` (8/8), `reviews/pr-236-medium.md` (5/5), `reviews/pr-236-check-medium.md`
(4/4), `reviews/pr-236-check-2-medium.md` (3/3). Applied: high #1, #3, #4, #5, #6, #8; medium #1, #3, #5;
check-medium #1, #2. Check-2 had follow-ups only, listed below.

- Skipped #1 (`reviews/pr-236-check-2-medium.md`): "a truncated plan.md keeping one row beside ~70 slice files still sends a 1-item closing snapshot." - restates pr-236-medium #2: a follow-up, outside this slice's zero-item fault.
- Skipped #2 (`reviews/pr-236-check-2-medium.md`): "the last finished slice's card is not closed by an empty table." - accepted trade-off of Decision 2: a guard that let wind-down through would also let a broken parse close every card.
- Skipped #3 (`reviews/pr-236-check-2-medium.md`): "`source.list(SLICES_DIR)` runs twice (readSliceTexts already lists it)" - same as pr-236-high #7: a second directory listing per run costs nothing measurable.
- Skipped #3 (`reviews/pr-236-check-medium.md`): "plugin/scripts/sync-docs.mjs:945, nit. The guard looks only at `docs/plan/slices`; a repo with flat slice files elsewhere still sends the closing snapshot." - this repo's layout keeps slice files only in docs/plan/slices, which is where sync-docs reads them.
- Skipped #4 (`reviews/pr-236-check-medium.md`): "plugin/scripts/sync-docs.mjs:947, nit. `list(SLICES_DIR)` also returns directories (git `ls-tree` lists subtrees), so a folder named `01-x.md` counts." - a directory named like a slice file in docs/plan/slices does not occur; very unlikely.
- Skipped #2 (`reviews/pr-236-medium.md`): "plugin/scripts/sync-docs.mjs:945, pre-existing. Guard fires only on empty table or zero items; a truncated plan.md keeping one row still sends 1 item beside ~70 slice files and the board closes ~69 items." - pre-existing on origin/main: a truncated plan that keeps one row is outside this slice's zero-item fault; a follow-up.
- Skipped #4 (`reviews/pr-236-medium.md`): "plugin/scripts/sync-docs.mjs:936, nit. Second `source.list(SLICES_DIR)` (high-pass 7, skipped), and the skip is computed after the whole snapshot is built; compute `emptyPlan` first and return early." - same as pr-236-high #7: a second directory listing per run costs nothing measurable.
- Skipped #2 (`reviews/pr-236-high.md`): "plugin/scripts/sync-docs.mjs:936 (and buildSnapshot:669), high. Decision 1 is not implemented." - Decision 1 was rewritten: done rows enter only as they do with open rows today.
- Skipped #7 (`reviews/pr-236-high.md`): "plugin/scripts/sync-docs.mjs:939, low. `source.list(SLICES_DIR)` is called a second time (`readSliceTexts` already lists it); with gitSource this is an extra `git ls-tree` against the shared 30 s deadline." - a second directory listing per run costs nothing measurable; cosmetic.

#### For CLAUDE.md (lifted 2026-12-02)

- The zero-item snapshot guard is one rule, the skip in `collect` (`isSliceFileName`) in `plugin/scripts/sync-docs.mjs`; a snapshot holding anything is sent (Slice 66: docs/plan/slices/66-empty-table-keeps-synced-items.md).

#### Not yet verified

- [session] The next real doc sync of a repo whose table is empty prints the skip line and closes nothing.
