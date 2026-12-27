### Slice 96 — A helper's rows survive other reports, and `--key` works outside a git repo

*Built and reviewed 2026-12-27 (code at `8d35fac`); merged through PR #326 on the owner's word 2026-12-27.*

**Untried:** none

**Analytics:** none: nothing a user taps or sees changes, only which rows are kept

**Touches:** `src/domain/steps.ts` (over 20 lines), `src/domain/stepTypes.ts` (under 20 lines), `src/domain/upsert.ts` (under 20 lines), `test/helperRows.test.ts` (new), `plugin/scripts/report-progress.mjs` (under 20 lines), `plugin/scripts/report-progress.test.mjs` (under 20 lines), `docs/clients.md` (under 20 lines), `plugin/scripts/hooks/session-done.mjs` (under 20 lines), `plugin/scripts/hooks/hooks.test.mjs` (under 20 lines), `plugin/CLAUDE.md` (under 20 lines), `test/taskSteps.test.ts` (under 20 lines)

**Migrations:** none

**Why.** A helper's rows disappear from the card when someone else reports, and a script run outside a git repo cannot report even though its key names the project.

Read 2026-12-26 on `origin/main` (`a11cbf4`). Both faults are read from code and tests; neither was reproduced by a run, and which report dropped the rows in the Slice 715 session is not known.

*Helper rows.*

- `keepMirroredLevel` (`src/domain/steps.ts:638-655`) drops every stored step the report does not list and keeps only its task rows. It runs for every report that is not a hook's, `under_step` ones too (`src/domain/upsert.ts:69` and `:74`).
- So an `under_step` report on a session step (a brief with a `Board step:`, `plugin/scripts/hooks/session-done.mjs:319`) drops the `agent-` rows under that step, with what those helpers reported. A session's whole-list report that sends a step with `children` does the same.
- A hook report keeps a step's stored own children only when it sends none (`hookStep`, `steps.ts:587-592`), so rows written through `under_step` directly under a session step can be dropped there too.
- Partly deliberate: "a list with fewer steps drops the others" (`src/mcp/instructions.ts:21`), and `under_step` replaces that step's children. Not deliberate for `agent-` rows: Slice 53's ownership rule says each owner's rows survive the other owner's writes, and the hook owns them. Task rows got this protection (Slice 65 item 1); helper rows did not.

*`--key`.*

- `reportProject` (`plugin/scripts/report-progress.mjs:837-842`) returns `folder && slash > 0 ? <key's project> : folder`, so with no git repo (and no `AGENT_BOARD_PROJECT`) it returns null and nothing is sent.
- Deliberate as written: the comment at `:836` says "Null outside a git repo without `--project`, a key or not" (commit `a3a644f`). The rule behind it (Slice 89) is never to guess a project from a folder name. A project typed in the key is not a guess, so this slice changes it.

**Decisions** (by the planning session, 2026-12-26).

- A row written through `under_step` is marked as a helper row in the stored steps. The server sets the mark; a mark a client sends is ignored.
- **Must survive:** `agent-` rows with their subtrees on any report that is not a hook's; marked rows on any whole-list report, hook or not. When their parent step is still listed they stay under it, after the rows sent; when it is dropped they move to the closest kept ancestor, as task rows do.
- **Must still drop:** a session's own steps the report does not list; a helper's earlier rows that its new `under_step` list on the same step leaves out (`[]` clears them, and keeps `agent-` rows); `agent-` rows a hook report no longer sends.
- Kept rows never get a report refused: over the step or depth limit, finished kept rows are trimmed oldest first, like task rows.
- Not covered: two helpers briefed with the same `Board step:` still replace each other's plain rows, because a report does not say which helper wrote a row.
- With `--key <project>/...` and no `--project`, the key's project is sent without asking git. A key with no `/` and `--slice` behave as today.
- The project taken from a key is sent through `slugify`, as the folder's is, so `Demo-App/task-1` files under `demo-app` and makes no second group on a board with no projects list. The key itself is sent as typed, and so is `--project` (added 2026-12-27).
- A helper whose brief has a `Board parent:` naming another card and no `Board step:` is told to follow the brief: its row id exists only on the session's own card. The other two cases (both lines given; `Board parent: none`) stay as they are (added 2026-12-27).

**Work.**

- [x] 1. Mark rows written through `under_step` and keep the mark when stored steps are read back.
- [x] 2. Keep `agent-` and marked rows as in *Decisions*, on the plain, `under_step` and hook paths, including the limit trim.
- [x] 3. `reportProject`: the key's project before the folder's; correct its comment and the header lines at `:50-51`.
- [x] 4. `docs/clients.md`: which rows survive, and that `--key` needs no git repo.
- [x] 5. `startContext` (`plugin/scripts/hooks/session-done.mjs:319`): say that the row id exists only on this key and that a `Board parent:` naming another card, with no `Board step:`, follows the brief; the same in `plugin/CLAUDE.md` and `docs/clients.md`.
- [x] 6. `reportProject`: the key's project goes through `slugify`.
- [x] 7. `plugin/scripts/report-progress.test.mjs:184` and `:191`: test names cite no slice of another repo's plan; drop that suffix.

**Verification.** Write each test first and see it fail.

- Helper rows, `test/helperRows.test.ts`: an `under_step` report on a session step keeps a sibling `agent-` row and its children; a session's whole-list report that sends the step with other `children` keeps that `agent-` row and a marked row; the same through a hook report for the marked row. Also: an unlisted own step still drops, a helper's second list replaces its first, and a report over the limit because of kept rows is trimmed, not refused.
- `--key`, `plugin/scripts/report-progress.test.mjs`: run the CLI from a folder that is not a git repo with `--key other-app/slice-4` and no `--project`; the fake board gets one request with project `other-app`. `--slice 4` from the same folder still sends nothing.
- `--key Demo-App/task-1` sends project `demo-app` and the key unchanged; `plugin/scripts/hooks/hooks.test.mjs` covers the new brief sentence.
- `npm run lint`, `npm run typecheck`, `npm test`.

**Checks at `8d35fac`.** `npm run lint` exit 0, `npm run typecheck` exit 0, `npm test` exit 0 (vitest: 63 files, 1345 tests passed; plugin `node --test`: 772 passed, 0 failed).

*Changed while building:* no change from the plan reported. The one change after the first build is the review fix under *From review*.

*From review:* no findings skipped. The small findings are not fixed and are listed below.

- review read: reviews/s96-high.md findings 5/5 "shows that row twice"
- review read: reviews/s96-medium.md findings 3/3 "the new test covers only a marked row matched by label"
- Review 1 (high, at `86c5172`): 1 important finding, applied in `8d35fac` with a test on the plain and the hook path. An id-less step with the same label as a stored marked helper row was shown twice (`src/domain/steps.ts`).
- Check pass (medium, at `8d35fac`): 0 important findings.

#### For CLAUDE.md

Replaces the root rule that starts "Mirrored task rows":

- Mirrored task rows (id prefix `TASK_ROW_PREFIX`, `src/domain/steps.ts`) are written only by hook reports. Marked helper rows (written through `under_step`) survive any whole-list report, and `agent-` rows any report that is not a hook's; the step-limit fit of these kept rows is only `fitMirroredRows`. Plugin side: `plugin/CLAUDE.md` (Slice 53: docs/plan/slices/53-task-tools-steps.md; Slice 96: docs/plan/slices/96-helper-rows-and-key.md).

#### Small review findings (not fixed)

- src/domain/steps.ts:641 marked helper rows cannot be cleared by a whole-list report, so a crashed helper's rows stay; this follows the Decisions (reviews/s96-high.md #2)
- src/mcp/schemas.ts:94 this text and `src/mcp/instructions.ts:21` still say an empty or shorter list drops rows (reviews/s96-high.md #3)
- src/domain/steps.ts:599 formatting slip: the closing brace of `hookStep` sits on its return line (reviews/s96-high.md #4)
- src/domain/steps.ts:386 `fitMirroredRows` now trims helper and `agent-` rows too, the root `CLAUDE.md` rule "owned only by hook reports" is out of date, and a comment names `fitKeptRows`, which does not exist (reviews/s96-high.md #5)
- test/helperRows.test.ts:95 the new test covers only marked rows matched by label: no `agent-` or task row case, and `helper: true` is not asserted (reviews/s96-medium.md #1)
- src/domain/steps.ts:682 `keepMirroredLevel` matches with `sameStep` while the hook path uses `storedMatches`, so a new explicit id with a stored helper row's label gives two rows on the plain path (reviews/s96-medium.md #2)
- src/domain/steps.ts:664 a marked row matched by label counts as an ordinary step for the step limit; negligible (reviews/s96-medium.md #3)
