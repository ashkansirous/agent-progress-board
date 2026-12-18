### Slice 91 — The sync adopts a session-made slice card whose slice is still open, so its parts and checks show

**Touches:** `plugin/scripts/sync-docs.mjs`, `plugin/scripts/sync-docs.test.mjs`, `src/application/board.ts`, `src/domain/docSync.ts`, `src/domain/upsert.ts`, `src/infrastructure/d1Repository.ts`, `test/` (sync tests)

**Why.** Slice 90 made the sync close a session-made slice card whose slice the plan no longer lists as open, and it
never upserts over a session-made card whose slice is still open (that would take the card over). So such a card keeps
no parts and no checks from the plan: its page reads "0 of N parts" while the slice file says a part is merged. The
owner saw this on a slice whose first part had merged and whose card was made by a session.

**Decisions (planning session, 2026-12-18; open points are listed, not decided):**
- The sync adopts an unsynced slice card whose number has an open row: from then on the card is a doc-synced card (the
  plan owns its title, parent, parts and checks) and its key and history stay.
- Open point 1: status. The plan's status and the session's live status (in_progress with a fresh heartbeat) must not
  overwrite each other; a live session keeps `in_progress` until its heartbeat expires, then the plan's status applies.
- Open point 2: ownership of the session's own steps on the card: kept as steps, shown beside the plan's parts.
- Open point 3: a card under another spelling of the project key must not become two cards (Slice 90 small finding).
- Adoption never touches a done or archived card, and never a card with an open question to the owner.

**Work:**
- [ ] 1. Decide the three open points above with the owner's words or a recorded default, in this file.
- [ ] 2. Plugin: send an adoption upsert for an unsynced slice card with an open row; the server accepts it and flips the
  card to doc-synced without changing its key, history or live status.
- [ ] 3. Tests for: adoption keeps history and live status; a done, archived or asking card is not adopted; parts and
  checks appear from the slice file after adoption; no duplicate under another spelling.
- [ ] 4. Live check after the deploy: a session-made card with an open row shows its parts after one sync (record counts
  only, never real slice numbers).
