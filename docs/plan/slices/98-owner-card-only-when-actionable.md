### Slice 98 — Doc sync makes an owner card only when the owner can act now

*Built 2026-12-27, merged as PR #327: approved by the owner the same day.*

**Untried:** none

**Analytics:** none: a gate in the script that syncs plan files to the board; it adds no screen, button or choice

**Touches:** `plugin/scripts/sync-docs.mjs` (over 20 lines), `plugin/scripts/sync-docs.test.mjs` (over 20 lines), `plugin/CLAUDE.md` (under 20 lines), `plugin/skills/agent-board/SKILL.md` (under 20 lines), `docs/clients.md` (under 20 lines)

**Migrations:** none

**Why.** `ownerItems` in `plugin/scripts/sync-docs.mjs` makes a "Waiting for you" card from any `**You:**` line, also when its start date is in the future, when the thing to look at is not built, or when an agent does the step. The owner wants a card only when they can act now.

**Decisions.**

- **An agent's step makes no card.** A leading `[session]`, `[cloud]`, `[chrome]`, `[phone]` or `[agent]` tag before `**You:**` means an agent does it: the line is a normal check of its slice. `[owner]` and an untagged line stay owner steps. This changes the existing `[phone] **You:**` test on purpose.
- **A future start date makes no card.** Only at the very start of the line's action: `from <date>`, `on <date>` (that day counts) or `after <date>` (the day after). Dates: `2026-12-29`, `29 December`, `29 December 2026`, short month names too. A date with no year is the occurrence closest to today. A date anywhere else in the line is ignored. The slice row's status `planned, starts after <ISO date>` holds its lines the same way. From the start day on, the card appears at the next sync.
- **An unbuilt slice or part makes no card.** Held when the line starts with `after part <X>` or `once part <X>` and that part of the slice file is not done; also when the slice's row is plain `planned` (no "partly built", no merged PR in the row). A line that unblocks the building is never held by this second case: its action starts with approve, allow, decide, choose, pick, answer, say, confirm, sign in, create or merge.
- **In doubt, make the card.** An unreadable date, an unknown part or a slice in progress without the wording above keeps its card: a real ask must never be lost.
- Every held line prints one notice to stderr naming the slice and the reason. A slice with some held and some open lines gets a card with only the open ones.
- A card whose lines are all held closes at the next sync as a card that left the plan does, and opens again when the gate opens. The clock is passed in, so tests fix the date.

**Work.**

- [x] 1. The three gates in `sync-docs.mjs`, as pure functions with the date passed in.
- [x] 2. Tests: each gate held and open, the boundary days, a year change (a December date read in January and the reverse), an ambiguous line keeps its card, mixed lines, the notice text, and a held card that opens later.
- [x] 3. The rule in the plugin skill, `plugin/CLAUDE.md` and `docs/clients.md`: how to write a line so it is held or shown.

**Results (2026-12-27).**

- On the branch head `6e2868d`: lint 0, typecheck 0, `npm test` 0 (Vitest 1332 passed in 62 files, node --test 780 passed).
- On the tree with `main` merged in (`a8b6e01`): lint 0, typecheck 0, `npm test` 0 (Vitest 1345 passed in 63 files, node --test 784 passed).
- Review `s98-high.md` (high): 0 important findings.

**Review findings left open.**

- Small, not fixed: an action starting with a number and the word "may" is read as a date, so the card is held by mistake.
- Small, not fixed: a placeholder in the PR column counts as a PR, so the plain `planned` gate does not fire and the card stays.
- Small, not fixed: a lettered part with no checkboxes never counts as done, so `after part <X>` holds for as long as it has none.
- Small, not fixed: "today" is the UTC day, so a date gate can open or hold some hours off the owner's midnight.

**Verification.** Write each test first and see it fail. `npm run lint`, `npm run typecheck`, `npm test`. A `**You:**` line on a slice whose part is unbuilt makes no card.
