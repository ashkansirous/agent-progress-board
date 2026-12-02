### Slice 58 — Archive follow-ups from Slice 50's reviews

*Planned 2026-11-26 by plan-cleanup, moved out of Slice 50.*

*In progress (wave 2026-12-02), draft PR.*

**Migrations:** none (premise check 2026-12-02: events reuse existing statuses; next free stays 0013).

**Placement:** cloud

#### Decisions (coordinator, 2026-12-02, from the premise check)

1. Item 1: a test counts the D1 statements of a 200-item `apply_batch` that revives synced rows. D1 batches are atomic, so never split one write into several batches. If the count is over 900 (the Workers paid limit is 1000 queries per invocation; the builder confirms the number with context7 or the Cloudflare D1 limits page and writes the source here), fold `SYNC_REVIVE` into the upsert statement it follows; otherwise record the measured count in this file and change no SQL.
2. Item 2: the archive writes one `archived` event per row the statement archived (the named keys and every part and check archived with them), and a revive writes one event per revived row with the row's new status and the note `restored`. Same event shape and the same `changes() > 0` binding as the other events (repo CLAUDE.md, `SYNC_EVENT`).
3. Item 3: walk the chain. `docSyncChildren` loads every descendant of the target (a recursive query, at most 4 levels, archived and closed rows included), so the early check sees the doc-synced grandchild and the reply names it. No advisory-only check.

**Product:** agent-progress-board. Moved out of Slice 50 (docs/plan/slices/50-batch-and-archive.md), whose own work is built.

*Check 2026-11-26 (plan-cleanup-check):* verdict keep open, not started. Read on `origin/main` (7318d16): `SYNC_UPSERT` still sets `archived_at = excluded.archived_at` (item 5), `ARCHIVE_EVENTS` still writes only for named keys (item 2), `SYNC_REVIVE` and `docSyncChildren` unchanged, `SYNCED_ROWS` comment still says "live" (item 7); no commit touches this slice's files after Slice 50/51. Every item is own work, no outside waits.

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

- Item 1: measured in `test/archive.test.ts`: a 200-item `apply_batch` that revives synced rows is one batch of 600 statements (revive, restored event, upsert per write; 800 when each write also changes status and adds its sync event). Under 900, so no SQL was cut or chunked. The Cloudflare limit page (developers.cloudflare.com) was not reachable from the build session (host not allowed), so the 1000-queries-per-invocation figure is the coordinator's, not confirmed here.
- Item 2: `ARCHIVE_EVENTS` writes one `archived` row per archived row; `RESTORE_EVENTS` writes one `restored` row per revived row, before `SYNC_REVIVE` with the same guard (the named key shows the status of its write).
- Item 3: `loadForSync` also loads every descendant of the named keys (4 levels, archived and closed rows too), so `docSyncChildren` walks the whole chain.
- Item 5: `SYNC_UPSERT` keeps `archived_at` when `in_doc_sync` is 0. No end-to-end test: the revive statement runs first on any read row and `planItem` always writes `in_doc_sync = 1`.

#### Not yet verified

- The D1 per-invocation statement limit (Decision 1) against the Cloudflare D1 limits documentation.
