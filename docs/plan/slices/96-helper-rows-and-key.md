### Slice 96 — A helper's rows survive other reports, and `--key` works outside a git repo

*Planned 2026-12-26 (ClaudeSkills Slice 595 item 10, seen in a Slice 715 session).*

**Untried:** none

**Analytics:** none: nothing a user taps or sees changes, only which rows are kept

**Touches:** `src/domain/steps.ts` (over 20 lines), `src/domain/stepTypes.ts` (under 20 lines), `src/domain/upsert.ts` (under 20 lines), `test/helperRows.test.ts` (new), `plugin/scripts/report-progress.mjs` (under 20 lines), `plugin/scripts/report-progress.test.mjs` (under 20 lines), `docs/clients.md` (under 20 lines)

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

**Work.**

- [ ] 1. Mark rows written through `under_step` and keep the mark when stored steps are read back.
- [ ] 2. Keep `agent-` and marked rows as in *Decisions*, on the plain, `under_step` and hook paths, including the limit trim.
- [ ] 3. `reportProject`: the key's project before the folder's; correct its comment and the header lines at `:50-51`.
- [ ] 4. `docs/clients.md`: which rows survive, and that `--key` needs no git repo.

**Verification.** Write each test first and see it fail.

- Helper rows, `test/helperRows.test.ts`: an `under_step` report on a session step keeps a sibling `agent-` row and its children; a session's whole-list report that sends the step with other `children` keeps that `agent-` row and a marked row; the same through a hook report for the marked row. Also: an unlisted own step still drops, a helper's second list replaces its first, and a report over the limit because of kept rows is trimmed, not refused.
- `--key`, `plugin/scripts/report-progress.test.mjs`: run the CLI from a folder that is not a git repo with `--key other-app/slice-4` and no `--project`; the fake board gets one request with project `other-app`. `--slice 4` from the same folder still sends nothing.
- `npm run lint`, `npm run typecheck`, `npm test`.
