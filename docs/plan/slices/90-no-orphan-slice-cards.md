### Slice 90 — The board holds no slice card the plan does not list as open

**Touches:** `src/application/board.ts`, `src/domain/docSync.ts`, `src/infrastructure/d1Repository.ts`, `src/mcp/tools.ts`, `plugin/scripts/sync-docs.mjs`, `plugin/scripts/sync-docs.test.mjs`, `test/` (sync and grouping tests)

**Why.** On 2026-12-18 the owner saw a Planned list of 26 cards on a board whose plan listed 19 open slices. Four were
cards a session had made itself ("claimed, draft PR", source `agent`) for slices that merged weeks ago; their heartbeat
had expired and nothing ever closed them. The plan sync only closes the cards it made, and the page keeps every open
slice card under Planned by design (Slice 138 D2: a stale heartbeat must not hide a planned slice), so these cards stayed
for up to four weeks. Three more cards were already `done` and still showed under Planned in the owner's screenshot; the
deployed page runs the current grouping code, which lists a done slice with no open check as finished, so that is a
separate fault to find.

**Owner requirements (2026-12-18):**
1. No stale slice card stays on the board, whoever made it and whoever merged the slice. Clean-up may wait for the end of a
   night run; by then the board is clean.
2. The board shows the plan as it is: a slice waiting for priority shows as Planned. This already holds (Slice 138 D2) and
   must keep holding: a slice the plan lists as open is never closed by this slice, whatever its heartbeat.

**Decisions (planning session, 2026-12-18):**
- The plan sync closes a slice card (type `slice`, key `<project>/slice-<number>`) whatever its source when the documents
  list no open row for that number: the number is in the done file, or in neither. A card whose number has an open row is
  never closed. A card that is already done or archived is left alone.
- `list_synced` also lists slice cards the sync did not create (no stored document hash), each marked `unsynced: true`
  with an empty hash, so the plugin sees them; the plugin's existing hash comparison must not upsert them.
- A closed orphan carries the note "Left the plan" so the history says why.
- The sync runs at the end of every night run already (the plan cleanup runs the plugin's sync-docs); no new trigger.
- Parts: a slice card made by a session shows no parts until the sync reads its slice file, so a merged part can read
  "0 of N". Check whether the sync should fill the parts of an unsynced slice card from its slice file once its number
  has an open row; do it only if small, otherwise write it as a follow-up slice.

**Work:**
- [ ] 1. `list_synced` lists unsynced slice cards (`unsynced: true`); test in `test/`.
- [ ] 2. `planOperations` in `plugin/scripts/sync-docs.mjs` closes an unsynced slice card whose number has no open row and
  leaves one with an open row alone; tests in `plugin/scripts/sync-docs.test.mjs` for: orphan closed, open row kept, done
  card untouched, an unsynced card with an open row not upserted over.
- [ ] 3. Find why three done slice cards showed under Planned on the deployed page: read what the board serves for them
  (status, checks, parent) and the grouping input; fix the cause or write it down with the evidence.
- [ ] 4. Parts for an unsynced slice card with an open row: decide per the last Decision above; record the outcome here.
- [ ] 5. Live check after the deploy: run the plugin's sync-docs against the live board, then read `list_synced` and the
  page's Planned count against the plan's open rows (record counts only, never real slice numbers).
