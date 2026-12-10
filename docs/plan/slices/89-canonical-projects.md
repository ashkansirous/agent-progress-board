### Slice 89 — The board files work only under known projects, so no stray groups appear

*Planned.*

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
- Keys keep their own prefix; only the `project` field is mapped. Archived items are not migrated.

**Work**
- [ ] Server: `readProjects` accepts `aliases: string[]`; one `resolveProject(config, raw)` maps a raw name to an id or
      null; every tool that writes an item's project (`report_progress`, `upsert_item`, `apply_batch`, `sync_snapshot`,
      `ask_human`) stores the id and refuses null with "unknown project <raw>; known: <ids>". Unit tests: alias, case,
      punctuation, unknown, empty list.
- [ ] `src/mcp/instructions.ts` (and its mirror in `plugin/skills/agent-board/SKILL.md`): a chat uses one of the
      board's project ids, or `chats`; the refusal names them.
- [ ] `config/board.example.json`, `docs/setup/own-board.md`, `docs/clients.md`: show `aliases` and the refusal.
- [ ] Plugin `projectSlug()`: not a repo (or git missing) gives null instead of the folder name; update its tests and
      every caller that assumed a non-null slug (`plugin/scripts/hooks/hook-input.mjs`, `plugin/scripts/hooks/owner-cards.mjs`,
      `usage-tick.mjs`, `sync-docs.mjs`) to skip quietly.
- [ ] Live config: add the owner's aliases to the live `BOARD_CONFIG` through the normal config path, and list every
      project id the board's open items use today, so none is refused after the release.

**Verification**
- Unit tests above pass (`npm test`).
- Live, after the release: `report_progress` with an alias lands under its id; an unknown project is refused and
  `list_open` for it stays empty.
- A plugin test with a fake git that fails (not a repo) sends nothing.
