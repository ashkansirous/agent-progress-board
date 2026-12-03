### Slice 58 — Archive follow-ups from Slice 50's reviews

*Planned 2026-11-26 by plan-cleanup, moved out of Slice 50.*

*Built 2026-12-02 as PR #238 (code first written by cloud run cse_012UYzYVCvUKZV5MEzn5jMcG, then fixed locally), merged as PR #238 (968eb01) at 03:21Z on 2026-12-02. Checks at the last fix: lint, typecheck, 1026 vitest and 585 plugin tests passed; the `run-checks` rerun is pending.*

**Migrations:** none (premise check 2026-12-02: events reuse existing statuses; next free stays 0013).

**Placement:** cloud

#### Decisions (coordinator, 2026-12-02, from the premise check)

1. Item 1: a test counts the D1 statements of a 200-item `apply_batch` that revives synced rows. D1 batches are atomic, so never split one write into several batches. If the count is over 900 (the Workers paid limit is 1000 queries per invocation; the builder confirms the number with context7 or the Cloudflare D1 limits page and writes the source here), fold `SYNC_REVIVE` into the upsert statement it follows; otherwise record the measured count in this file and change no SQL.
2. Item 2: the archive writes one `archived` event per row the statement archived (the named keys and every part and check archived with them), and a revive writes one event per revived row with the row's new status and the note `restored`. Same event shape and the same `changes() > 0` binding as the other events (repo CLAUDE.md, `SYNC_EVENT`).
3. Item 3: walk the chain. `docSyncChildren` loads every descendant of the target (a recursive query, at most 4 levels, archived and closed rows included), so the early check sees the doc-synced grandchild and the reply names it. No advisory-only check.
4. One revive rule (coordinator, 2026-12-02, after a second review strike: pr-238-high #1 #4, then pr-238-medium #1 #2 #5). A write revives an archived row only when its parent is absent or will not be archived once this whole call has run (the parent's state after the batch, whatever the parent's `in_doc_sync` and wherever it sits in the batch). One pure function in `src/domain/docSync.ts` decides it, and every plan path (`planItem`, `revivedKeys` for both `sync_snapshot` and `apply_batch`, `closeTargets`) calls it; `SYNC_REVIVE` and `RESTORE_EVENTS` express the same condition (parent `archived_at IS NULL` at execution, after the parent's own revive earlier in the batch). A child that stays archived is planned with the `archived_at` storage writes (the parent's), so `docFieldsDiffer` sees no change. A test runs each case (doc-synced parent, plain archived parent, parent revived later in the batch, no parent) through both the plan and storage and asserts they agree.
   Addendum (coordinator, 2026-12-02, pr-238-check-medium #1-#3): "revived" means exactly the rows `SYNC_REVIVE` un-archives (the same subtree and the same `archived_at` match), so `revivedKeys` leaves out a row whose `archived_at` differs from its revived ancestor's; `closeTargets` closes every dropped row in a revived subtree at any depth (grandchildren too), not only direct children; and the `sync_snapshot` path plans `archived_at` through `archivedAtAfterWrite`, the same as `apply_batch`. The agreement test gains a grandchild case and a differing-`archived_at` case.

**Product:** agent-progress-board. Moved out of Slice 50 (docs/plan/slices/50-batch-and-archive.md), whose own work is built.

*Check 2026-11-26 (plan-cleanup-check):* verdict keep open, not started. Read on `origin/main` (7318d16): `SYNC_UPSERT` still sets `archived_at = excluded.archived_at` (item 5), `ARCHIVE_EVENTS` still writes only for named keys (item 2), `SYNC_REVIVE` and `docSyncChildren` unchanged, `SYNCED_ROWS` comment still says "live" (item 7); no commit touches this slice's files after Slice 50/51. Every item is own work, no outside waits.

*Check 2026-12-03 (plan-cleanup-check):* verdict close, no new slice. All seven Work items are built (PR #238). The three *Open follow-ups* are closed as obsolete or not worth a slice: (a) depth mismatch (`loadForSync` 4 levels, `DESCENDANT_LEVELS` in `d1Repository.ts`): `itemProblem` (`src/domain/checks.ts`) allows only slice, part, check, so no real chain is deeper than 3; (b) `archiveOutlook` plus `planItem` planning twice: CPU only, bounded by the 200-item batch, nothing measured as slow; (c) parent cycle past 32 hops (`OUTLOOK_MAX_HOPS` in `docSync.ts`): `itemProblem` already refuses a `parent_key` cycle of any length (Slice 33, `ancestorKeys`, depth 20), so only corrupt data reaches it. The skipped review findings stay skipped for the same reason.

**Touches:** `src/infrastructure/d1Repository.ts`, `src/domain/docSync.ts`, `src/application/board.ts`, `src/application/archive.ts`, `test/*.test.ts`

#### Why

Review passes on PR #199 left eight findings, none of them data loss.

#### Work

- [x] 1. check-2 #5: `SYNC_REVIVE` adds a statement per write, so a 200-item batch uses about 600+ D1 statements; measure against the per-invocation limit and cut or chunk if near it.
- [x] 2. check-2 #6 and check-3 #5: `ARCHIVE_EVENTS` writes an `archived` event only for named keys, not the parts and checks the same statement archived; a revive writes no restored event.
- [x] 3. check-2 #7: `docSyncChildren` walks only rows `loadForSync` returned; a closed part/check or a live card in the chain can hide a doc-synced grandchild, so the early check passes and SQL refuses with the generic text. Treat the early check as advisory or walk the chain.
- [x] 4. check-3 #1 (`src/domain/docSync.ts`): an archived child dropped by the documents revives live with its slice because `closeTargets` skips archived rows; close it on revive.
- [x] 5. check-3 #2: `SYNC_UPSERT` ON CONFLICT sets `archived_at = excluded.archived_at`; a write with `in_doc_sync = 0` yields NULL and un-archives the row.
- [x] 6. check-3 #3: an explicit upsert of an archived child under an archived parent plans `archived_at: null`, so `docFieldsDiffer` reports a change every call.
- [x] 7. check-3 #4: reword the comments on `SYNCED_ROWS` and `ArchiveRepository.syncedPage` ("live" is wrong; archived rows are listed on purpose).

Each item first re-checks that the finding still holds on `origin/main`, with a test.

#### Built (2026-12-02)

- Item 1: measured in `test/archive.test.ts`: a 200-item `apply_batch` that revives synced rows is one batch of 600 statements (revive, restored event, upsert per write; 800 when each write also changes status and adds its sync event). Under 900, so no SQL was cut or chunked. The worst case (200 writes that also change status, plus an archive in the same batch) is asserted too and stays under 900. Limit source: Cloudflare D1 limits page (https://developers.cloudflare.com/d1/platform/limits), "Queries per Worker invocation ... 1000 (Workers Paid) / 50 (Free)", and "a `db.batch()` call counts as a single query against it, not one query per statement" (read 2026-12-02 by the coordinator via library-docs, context7 /llmstxt/developers_cloudflare_d1_llms-full_txt). A batch therefore never nears the limit, and no SQL was changed for it.
- Item 2: `ARCHIVE_EVENTS` writes one `archived` row per archived row; `RESTORE_EVENTS` writes one `restored` row per revived row, before `SYNC_REVIVE` with the same guard (the named key shows the status of its write).
- Item 3: `loadForSync` also loads every descendant of the named keys (4 levels, archived and closed rows too), so `docSyncChildren` walks the whole chain.
- Item 5: `SYNC_UPSERT` keeps `archived_at` when `in_doc_sync` is 0. No end-to-end test: the revive statement runs first on any read row and `planItem` always writes `in_doc_sync = 1`.

- Decision 4: `endsArchived` / `isRevived` / `archivedAtAfterWrite` in `src/domain/docSync.ts` are the one revive rule; `planItem` (explicit writes), `revivedKeys` (sync and batch) and so `closeTargets` use it, and `parentStaysArchived` is gone. `loadForSync` also loads the ancestors of the named keys (4 levels), so a plain archived parent is seen. `test/archive.test.ts` runs doc-synced parent, plain parent, parent revived later in the batch and no parent through both the plan and storage.

- Item 6: an explicit upsert of an archived child under an archived parent is planned with the `archived_at` storage writes (Decision 4), so `docFieldsDiffer` sees no change. Item 4: `closeTargets` closes dropped archived rows in a revived subtree at any depth (Decision 4 Addendum). Item 7: the comments on `SYNCED_ROWS` and `ArchiveRepository.syncedPage` were reworded.

#### Changed while building

- Decision 4 and its Addendum were added after the review rounds (a second strike on the same area), replacing the first per-case guards with one revive rule shared by `sync_snapshot` and `apply_batch`.

#### Not yet verified

- Nothing open for Decision 1: the D1 limit is confirmed from the Cloudflare limits page (see the Built note, Item 1).

#### Open follow-ups (check-2 nits, not fixed in this slice)

- `SYNC_REVIVE` and `RESTORE_EVENTS` recurse without a depth limit but `loadForSync` loads 4 levels, so a row deeper than 4 is revived without being planned or closed (`reviews/pr-238-check-2-medium.md` #1). Same concern as the skipped high #5 and medium #4 below.
- `archiveOutlook` plans each item and `planItem` plans it again when merges are built: CPU only (a 200-item batch plans 400 times) (check-2 #2).
- `endsArchived` returns true past 32 hops (`OUTLOOK_MAX_HOPS`), so a parent cycle reads as "stays archived"; needs corrupt data, and `itemProblem` could reject cycles (check-2 #3).

#### From review

- Fixed per the findings files' own Outcome sections: high 1, 2, 3, 4, 6, 7 (of 7); medium 1, 2, 5 (of 5); check-medium 1, 2, 3, 6 (of 6). The rest are listed below with reasons.
- `pr-238-check-2-medium.md` (3 nits): none fixed; recorded as open follow-ups above.

- Skipped #5 (`reviews/pr-238-high.md`): "Item 3's walk is limited to `DESCENDANT_LEVELS = 4` in `loadForSync`, but `ARCHIVE_ROWS` recurses without a limit." - items nest at most slice, part, check, so a 4-level walk covers every real chain; loading the extra rows is bounded by the 100-check limit.
- Skipped #3 (`reviews/pr-238-medium.md`): "`RESTORE_EVENTS` copies the recursive CTE and guard of `SYNC_REVIVE` word for word." - the two statements stay adjacent in one batch like `SYNC_EVENT` (repo CLAUDE.md), and the Decision 4 agreement test fails if they drift from the plan.
- Skipped #4 (`reviews/pr-238-medium.md`): "`loadForSync` walks descendants only `DESCENDANT_LEVELS` (4) deep, while `SYNC_REVIVE`, `RESTORE_EVENTS`, `ARCHIVE_ROWS` and `ARCHIVE_EVENTS` recurse without a limit." - same as pr-238-high #5: items nest at most slice, part, check, so the 4-level walk covers every real chain.
- Skipped #4 (`reviews/pr-238-check-medium.md`): "`loadForSync` loads every descendant of every named key with no `in_doc_sync` filter, on every sync, batch, upsert and archive call." - the read is bounded by the item tree (at most 100 checks per slice and 3 levels), so the row count per named key is bounded.
- Skipped #5 (`reviews/pr-238-check-medium.md`): "The `CASE WHEN excluded.in_doc_sync = 1 ... ELSE items.archived_at END` guard can never take its ELSE branch (`syncParams` always writes `in_doc_sync = 1`), and no test pins it." - kept as a guard for a future plain write; pr-238-high's item 5 test note already says no public call reaches it.

#### For CLAUDE.md (lifted 2026-12-02)

- The revive rule (does a write un-archive a row, and what `archived_at` the plan expects) is one set of functions in `src/domain/docSync.ts` (`endsArchived`, `isRevived`, `archivedAtAfterWrite`), mirrored by the guard in `SYNC_REVIVE` / `RESTORE_EVENTS`; the agreement tests in `test/archive.test.ts` hold them equal (Slice 58: docs/plan/slices/58-archive-follow-ups.md).

## Notes moved from CLAUDE.md (2026-12-02)

- The revive rule (does a write un-archive a row, and what `archived_at` the plan expects) is one set of functions in `src/domain/docSync.ts` (`endsArchived`, `isRevived`, `archivedAtAfterWrite`), mirrored by the guard in `SYNC_REVIVE` / `RESTORE_EVENTS`; `test/archive.test.ts` holds them equal (Slice 58: docs/plan/slices/58-archive-follow-ups.md).
