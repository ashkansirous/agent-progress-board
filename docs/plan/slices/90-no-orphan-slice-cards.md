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
- [x] 1. `list_synced` lists unsynced slice cards (`unsynced: true`); test in `test/`.
- [x] 2. `planOperations` in `plugin/scripts/sync-docs.mjs` closes an unsynced slice card whose number has no open row and
  leaves one with an open row alone; tests in `plugin/scripts/sync-docs.test.mjs` for: orphan closed, open row kept, done
  card untouched, an unsynced card with an open row not upserted over.
- [ ] 3. (code reading done, see Findings; the live read is item 5) Find why three done slice cards showed under Planned on the deployed page: read what the board serves for them
  (status, checks, parent) and the grouping input; fix the cause or write it down with the evidence.
- [x] 4. Parts for an unsynced slice card with an open row: decide per the last Decision above; record the outcome here.
- [ ] 5. Live check after the deploy: run the plugin's sync-docs against the live board, then read `list_synced` and the
  page's Planned count against the plan's open rows (record counts only, never real slice numbers).

#### Built (items 1, 2, 4)

- The board closes an unsynced slice card on a plugin `close` (`closeOperations` accepts `isOrphanCandidate`: type slice, not doc-synced, not done, not archived), with the note "Left the plan".
- One orphan rule (redesign): the orphan group is the slice card plus its not-done, not-archived, not-doc-synced parts and checks at any depth (`CLOSE_GROUPS` in `d1Repository.ts`, one recursive CTE; a done part is walked through). A group closes whole or not at all, only when the card is unmoved since the read (the same updated_at / live_status_at compare-and-set as the doc-synced close) and no member, the card included, is live (`workingNow`: in progress or blocked with a heartbeat inside the expiry, the stale sweep's cut-offs). `CLOSE_ROWS` closes a non-doc-synced row only as a member of an eligible group; `closableChildren` in `board.ts` lists the same members so the `raced` count is true. The plugin never sends an upsert for a key whose entry is `unsynced`.
- "Open row" means a listed slice item whose status is not `done`; the number is compared from the key suffix, so a card made under another spelling of the project still matches.
- Item 4 outcome: not done here. Filling parts means the sync takes over a session's card (an upsert flips `in_doc_sync`, replaces the title and parent, and mixes the plan's status with the session's live status), which breaks "never upsert over an unsynced card". Write it as a follow-up slice: adopt an unsynced card that has an open row, with its own decisions on status and ownership.

#### Findings (item 3, from the code only; the live board cannot be read from here)

- A done slice with no open check cannot be put under Planned by the grouping: `groupProject` sends every card whose status is `done` and that is not Built to `finished` (`src/domain/boardGroups.ts:209-211`) before it builds `planned` from the rest (`:213-215`); `test/boardGroups.test.ts:147` holds it.
- The status the page groups on is the stored one unless the slice is `open` or `stale` with a part in progress (`shownStatusOf`, `src/domain/parts.ts:116`, used at `src/api/board.ts:162`), which never turns a `done` card into another status. The page only draws `group.planned` (`web/src/PlannedSection.tsx:118`, `ProjectGroup.tsx:69`) and never regroups.
- Likely explanations, to be told apart by the live read in item 5: (a) the three cards were done slices with an open device check, which the grouping puts under the folded "Built" section (`PlannedSection.tsx:94`, same card face), not under Planned; (b) their stored status was not `done` when the screenshot was taken (a session report after the merge sets `in_progress` again: `src/domain/upsert.ts:120`); (c) the page was an older Worker build. No code fault was found, so nothing was changed for item 3.

#### Small findings left (from the two review passes)

- A built slice with open device checks counts as not open, so its card can be closed as an orphan.
- A card made under another project spelling can leave two cards.
- No cap or notice when many orphan cards close in one sync.
- Closing an orphan leaves its own parts and checks open (fixed in the high review's finding 2: the orphan close now takes its open parts and checks too).
- The per-key close result says closed even when the SQL guard refuses it; only the raced count shows it.
- High review 3: `WORKING_NOW` and `ORPHAN_SLICE` are SQL copies of existing rules (`isHeartbeatExpired`, `isOrphanCandidate`) with no equality test.
- High review 4: the per-key close result says closed when the guard refuses, and the plugin then blames "row(s) moved while the batch was written".
- High review 5: skipped unsynced items are counted as unchanged in the plugin's `planOperations`.
- High review 6: an open-status card with a fresh heartbeat can still be closed (the guard covers in_progress and blocked only).
- High review 7: no paging test mixes unsynced and synced rows, and the plugin's fake board has no unsynced entries.
- High review 8: the `list_synced` text in `apply_batch`, `SERVER_INSTRUCTIONS` and the `SKILL.md` mirror is not updated.
- Check 3: `raced` counts every listed member of a group refused on purpose, so a caller that retries on `raced > 0` retries needlessly.
- Check 3: `raced` is clamped to 0 across groups, so a refused group can be hidden by another group closing unlisted members.
- Check 3: a doc-synced part closed in an earlier chunk of the same batch becomes a group member for a later chunk and can pull an open session check closed.
- Check 3: no test for a `parent_key` cycle or for a group split across chunks (more than 200 rows).
- Follow-up: Slice 91 (adopt a session card that has an open row so its parts and checks show).

## Review

- Medium review of the build: `tmp/s90-medium.md` (1 important: an orphan close could end a running session's card; fixed with a server guard on a live heartbeat and a matching plugin skip; 6 small, listed above).
- One medium check pass over that fix: `tmp/s90-medium-check.md` (1 important: the guard covered only `in_progress`, not `blocked` or a card holding an open question; fixed by using the stale sweep's live set; 2 small, listed above).
- High: `reviews/slice-90-high.md` (2 important: fixed finding 2; finding 1 is the deferred part-count item, now Slice 91).
- Final medium check pass on the finding 2 fix: `reviews/slice-90-check2.md`.
- The orphan close was redesigned after three failed fix rounds (each patched another SQL clause that copied a rule): one group decision, `CLOSE_GROUPS`, replaces `ORPHAN_TAKEN`, `ORPHAN_CHILD` and the orphan branch of `CLOSE_ROWS`, with a test holding `workingNow` equal to the stale sweep's rule (this also closes High review 3 for `WORKING_NOW`). `reviews/slice-90-check3.md` will be the final check.
- Check 3 (redesign): reviews/slice-90-check3.md (1 important, scale: fixed by restoring the json_each prefilter; 4 small, listed above).
- No further review pass after the second fix (gate: one check pass). Checks run by the fix agent after it: typecheck, lint, vitest and the plugin `node --test` all green.
