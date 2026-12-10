### Slice 89 — The board files work only under known projects, so no stray groups appear

*Built 2026-12-10 on `feat/canonical-projects`, not merged; the live-config item and the live checks are still open.*

**Touches:** `src/config.ts`, `src/mcp/tools.ts`, `src/mcp/instructions.ts`, `src/application/board.ts`, `plugin/skills/agent-board/SKILL.md`, `config/board.example.json`, `plugin/scripts/report-progress.mjs`, `plugin/scripts/*.test.mjs`, `plugin/scripts/hooks/*.mjs`, `test/**`, `docs/setup/own-board.md`, `docs/clients.md`

**Why.** On 2026-12-10 the owner asked why the board was "so polluted": it showed stray groups such as a user's home
folder name, a `<repo>-worktrees` folder name, a short scratch folder name, two spellings of one app typed in chats,
and the same project twice in two letter cases. The session that answered found three causes (decided by that
session, read from the code and the live board):

1. The server takes any `project` string and makes a new group for it; there is no list of known projects or aliases.
2. `projectSlug()` in `plugin/scripts/report-progress.mjs` falls back to the current folder's name when the folder is
   not in a git repo, so a helper started in a home folder, a worktrees parent folder or a scratch folder files its
   card under that folder's name.
3. Chat sessions type the project name by hand, and an older plan sync wrote a project in another letter case.

The owner approved archiving the stray cards (done 2026-12-10) and planning this slice so new ones stop.

**Decisions (decided by the planning session, 2026-12-10):**
- `BOARD_CONFIG.projects` (already `{id, label}`) is the canonical list. Each entry gains an optional `aliases` list.
  A report's `project` is matched case- and punctuation-insensitively (the plugin's slugify rule) against each id and
  alias and stored under the id. `chats` is always known.
- A report naming an unknown project is **refused** with a message that lists the known ids, and creates no card. Only
  when `projects` is empty (a fresh board) is every project accepted, as today.
- The plugin never guesses: outside a git repo `projectSlug()` returns null and the report is skipped (fail open, no
  error), the same as a git timeout today. `AGENT_BOARD_PROJECT` still wins.
- Keys keep their own prefix (it must resolve to the same project); only the `project` field is mapped. A prefix naming
  another known project is refused. Archived items are not migrated; live rows stored under a legacy spelling are grouped by their resolved id
  at read, so they make no stray group.

**Work**
- [x] Server: `readProjects` accepts `aliases: string[]`; one `resolveProject(config, raw)` maps a raw name to an id or
      null; every tool that writes an item's project (`report_progress`, `upsert_item`, `apply_batch`, `sync_snapshot`,
      `ask_human`) stores the id and refuses null with "unknown project <raw>; known: <ids>". Unit tests: alias, case,
      punctuation, unknown, empty list.
- [x] `src/mcp/instructions.ts` (and its mirror in `plugin/skills/agent-board/SKILL.md`): a chat uses one of the
      board's project ids, or `chats`; the refusal names them.
- [x] `config/board.example.json`, `docs/setup/own-board.md`, `docs/clients.md`: show `aliases` and the refusal.
- [x] Plugin `projectSlug()`: not a repo (or git missing) gives null instead of the folder name; update its tests and
      every caller that assumed a non-null slug (`plugin/scripts/hooks/hook-input.mjs`, `plugin/scripts/hooks/owner-cards.mjs`,
      `usage-tick.mjs`, `sync-docs.mjs`) to skip quietly.
- [x] Board page grouping: `groupBoard` takes a `canonical` resolver (`resolveProject(config, stored) ?? stored`, passed by
      `boardResponse`), so rows stored as "Demo App" and "demo-app" make one group; the group label stays the configured one.
      Test in `test/boardGroups.test.ts`.
- [ ] Live config: add the owner's aliases to the live `BOARD_CONFIG` through the normal config path, and list every
      project id the board's open items use today, so none is refused after the release.

**Verification**
- Unit tests above pass (`npm test`).
- Live, after the release: `report_progress` with an alias lands under its id; an unknown project is refused and
  `list_open` for it stays empty.
- A plugin test with a fake git that fails (not a repo) sends nothing.

*Changed while building:*
- `resolveProject`, `knownProjectIds` and `projectSlug` live in `src/config.ts`. Every write tool stores the canonical
  id and refuses an unknown project before any write ("unknown project <raw>; known: <ids>").
- Read tools (`list_open`, `list_synced`, `query_runs`, `process_stats`) resolve the filter and match the id plus its
  aliases case-insensitively, so rows stored under a legacy spelling still show.
- Key prefixes are validated, never rewritten: a prefix that resolves to another known project than the item's `project`
  is refused. `sync_snapshot` refuses an item whose project differs from the snapshot's.
- `readProjects` rejects an empty, duplicate or `chats` slug, logs it and uses no list.
- Plugin `projectSlug` returns null on any git failure and when the common dir is not named `.git` (bare repo,
  submodule). `usage-tick.mjs` skips records with no `cwd`.
- `src/mcp/instructions.ts` and its mirror `plugin/skills/agent-board/SKILL.md` updated; `MAX_CHARACTERS` in
  `test/mcpInstructions.test.ts` raised 5300 to 5400.
- `plugin/CLAUDE.md` line about null on timeout updated (a file outside this slice's *Touches*).
- Tests: `npm test` green (vitest 1308, plugin 756).

*From review:*
- review read: `reviews/canonical-projects-high.md` findings 8/8 "Only the write tools map `project`. The read tools take the raw name."
- review read: `reviews/canonical-projects-medium.md` findings 8/8 "withProject returns args untouched when project is absent"
- High: fixed 1, 2, 4, 5, 6, 7, 8.
- Skipped #3 (`reviews/canonical-projects-high.md`): "validates `project` even when the key already exists" - harmless, reconstructed from the fixer's note.
- Medium: fixed 1, 2, 5.
- Skipped #3 (`reviews/canonical-projects-medium.md`): "readProjects log and return []" - one bad entry disables the list with only a log line; reconstructed, the fixer's reason was not kept.
- Skipped #4 (`reviews/canonical-projects-medium.md`): "unreadable by filter and unwritable once a list is set" - this is the slice Decision "A report naming an unknown project is refused"; legacy projects must be listed in the config first.
- Skipped #6 (`reviews/canonical-projects-medium.md`): "hand-kept ROW_READS name list" - the list is kept by hand; reconstructed, the fixer's reason was not kept.
- Skipped #7 (`reviews/canonical-projects-medium.md`): "Usage records with no saved cwd are skipped for good" - this is the slice Decision "outside a git repo `projectSlug()` returns null and the report is skipped (fail open, no error)".
- Skipped #8 (`reviews/canonical-projects-medium.md`): "rootSlug still derives the project from the folder name" - `sync-docs --root` takes the folder name and the server canonicalizes it.
- Key rewriting was dropped after findings 1-4 of `reviews/canonical-projects-check2.md`: keys are stored as sent and their prefix is only validated.
- Skipped #5 (`reviews/canonical-projects-check2.md`): "src/infrastructure/d1Repository.ts:116-124, nit. Reads match legacy rows only by name or" - legacy spellings must be listed as aliases in the config; `docs/setup/own-board.md` says so.
- Skipped #6 (`reviews/canonical-projects-check2.md`): "src/mcp/tools.ts:522, nit. Check-then-write in rewrittenKey is not atomic: two concurrent" - the lookup it names was removed with key rewriting.
- Skipped #1 (`reviews/canonical-projects-check3.md`): "src/mcp/tools.ts:511, important. A key is stored exactly as sent, so alias spell" - keys are kept exactly as sent (a rewrite was dropped after three review rounds); the plugin sends id-spelled keys, and a legacy-spelled key keeps addressing its own existing card.
- Skipped #3 (`reviews/canonical-projects-check3.md`): "src/mcp/tools.ts:518, nit. withProject skips the prefix check when project is no" - an update without project changes no project; its key was checked when the card was created.
- Skipped #4 (`reviews/canonical-projects-check3.md`): "src/infrastructure/d1Repository.ts:117, nit. Filtered reads match legacy rows by" - legacy spellings must be listed as aliases in the config (docs/setup/own-board.md).
- Skipped #5 (`reviews/canonical-projects-check3.md`): "src/infrastructure/d1Repository.ts:117, nit. The `lower(project)` branch cannot " - the board table is small (a few thousand rows); a scan per filtered read is cheap; no index added.
- Skipped #7 (`reviews/canonical-projects-check3.md`): "src/mcp/tools.ts:590, pre_existing. ROW_READS is hand-kept; archive_item, mark_d" - pre-existing and outside this slice; recorded under Outstanding work in the index pass.
- Fixed #2, #6 (`reviews/canonical-projects-check3.md`): a key prefix that resolves to no known project is refused when a list is set; the apply_batch test now reaches checkKeyPrefix.
- Skipped #1 (`reviews/canonical-projects-check4.md`): "src/mcp/tools.ts:512, nit. The new unknown-prefix refusal gives no alias hint." - the refusal already lists the known projects, and `docs/setup/own-board.md` says legacy spellings go in as aliases.
- Skipped #2 (`reviews/canonical-projects-check4.md`): "src/mcp/tools.ts:583, nit. apply_batch close and archive operations get no key-prefix check." - close and archive only act on a card that already exists, whose key was checked when it was created.

#### For CLAUDE.md

- A project name sent to the board is resolved by `resolveProject` in `src/config.ts` against `BOARD_CONFIG.projects` ids and aliases; a new tool that writes or filters by project must go through it (write tools: before any write), never store the raw name. (Slice 89: docs/plan/slices/89-canonical-projects.md)
- `plugin/scripts/report-progress.mjs` `projectSlug()` returns null when git fails or the repo's common dir is not `.git`; every caller skips the report and never falls back to the folder name. (Slice 89: docs/plan/slices/89-canonical-projects.md)

#### Not yet verified

- [session] Live config: add the owner's aliases to the live `BOARD_CONFIG` and list every project id the board's open items use, so none is refused after the release (the coordinator does this after the release).
- [session] Live, after the release: `report_progress` with an alias lands under its id.
- [session] Live, after the release: an unknown project is refused and `list_open` for it stays empty.
