### Slice 94 — One subject, one item: a slice's problems show inside the slice

*Planned.*

**Untried:** none

**Touches:** `src/domain/boardGroups.ts`, `src/domain/checks.ts`, `src/application/board.ts`, `src/api/boardDto.ts`, `src/api/board.ts`, `src/mcp/instructions.ts`, `plugin/skills/agent-board/SKILL.md`, `web/src/ProblemsSection.tsx`, `web/src/PlannedSection.tsx`, `web/src/DoneSection.tsx`, `web/src/Tile.tsx`, `web/src/Detail.tsx`, `web/src/planningText.ts`, `web/src/strings.ts`, `web/src/planning.css`, `web/src/model.ts`, `test/boardGroups.test.ts`, `test/upsert.test.ts`, `test/pluginRules.test.ts`, `test/mcpInstructions.test.ts`, `e2e/planning.spec.ts`, `e2e/fixture.ts`, `CLAUDE.md`

**Why.** Owner, 2026-12-23 (request copied in `docs/design/README.md`): "One subject, one item. A problem or bug with a slice (the board data already carries `slice`) is not a card: it shows inside that slice, on the card and in the drawer, for planned and built slices. A built slice with an open problem is flagged on the Built line. 'Problems with no slice yet' lists only the rest. A slice planned to fix a bug is labelled 'Bug fix'. Decide and write down how the plan sync and agents stop filing a second card for a slice's own problem (e.g. 'Slice 504 B5: ...'), and how the existing ones are folded in." The mock is `docs/design/Main.dc.html`, `BoardDark.dc.html`, `BoardPhone.dc.html` and `BoardPhoneDrawer.dc.html`; `canvas.json` `notes.boardNote` explains it.

Read 2026-12-23 from `origin/main` (`05d4886`):

- A bug or problem names its slice by `parent_key` (`src/mcp/schemas.ts`); the board data gives it as `groups[].problems[].slice`, null when that slice is not on the board (`problemOf` in `src/domain/boardGroups.ts`).
- Every open bug and problem without a question is in one `problems` list with a chip "Slice N planned" or "No slice yet" (`web/src/ProblemsSection.tsx`, `web/src/planningText.ts`). Its heading is "Problems and bugs · {n}"; there is no "Bug fix" label.
- The plan sync never files bug or problem cards: `plugin/scripts/sync-docs.mjs` sends only slice, waiting and owner cards, parts and checks. So a card like "Slice 504 B5: ..." is an agent's own report. Not proven which rule makes agents file it; the likely one is the owner's global rule "report a bug or blocker at once as its own card" (the config repo's Slice 578 changes that wording).

**Decisions (decided by the planning session, 2026-12-23, as the owner asked for them to be decided and written down).**

- **How agents stop filing a second card.** The board's rules text (`SERVER_INSTRUCTIONS` and its mirror in the plugin skill) says: a problem with your own slice's work is reported on that slice's card, as a blocked step with a note; a bug or problem card is only for something no slice covers, and when a slice is planned for it later, its `parent_key` is set to that slice.
- **How the server catches the ones still filed.** A bug or problem report with no `parent_key` whose title starts with "Slice N" (the form `splitSliceTitle` already reads) is attached to that project's slice N when that slice is on the board. It is stored as sent, with the parent set; it is not refused, because reporters fail open. The rule lives in one function used by `report_progress` and `upsert_item`.
- **How it shows.** `groupBoard` stays the one grouping rule: a bug or problem whose slice is on the board is listed under that slice (`problems` on the slice, for planned and built slices) and leaves the project's problems list; that list is headed "Problems with no slice yet". A slice with a bug under it is labelled "Bug fix". A built slice with an open problem is flagged on the Built line. The page never regroups.
- **How the existing ones are folded in.** No data change by hand: the attach-by-title rule is also applied at read to stored cards with no parent, so cards filed before this slice fold in on the first load after the deploy. B3 lists how many did.
- The plan sync needs no change (it files none).

#### Design (Board mocks: `Main.dc.html`, `BoardDark.dc.html`, `BoardPhone.dc.html`, `BoardPhoneDrawer.dc.html`, added 2026-12-23)

Four frames (desktop light, desktop dark, phone 412, phone drawer 412x915); they agree with the Decisions above. Line numbers from the sections table in `docs/design/README.md` (the same in all four): Planned 130, Problems with no slice yet 177, drawer h2 238, drawer blocks 292. The texts are built by the script at the foot of `Main.dc.html`. The colours are `probFg`, `bugBg`/`bugBd`/`bugFg`, `probBg`/`probBd`, `sliceFg`, all palette keys already: **no palette key is added**. Slice names and problem texts in the mock are made up.

- **Planned card (A).** The kicker reads "Slice 12 · Bug fix" when a bug is under the slice, else "Slice 12". Under the title, 12px/600 `probFg`: "2 open problems found in this slice" (one: "1 open problem found in this slice"). No line when there is none.
- **Built card (A).** Under the title, 12px/600 `probFg`: "1 open problem: a log row is lost after rotating the phone" (the problem's title).
- **Built fold line (A).** "Built · 3 (code merged, checks not tried) · 1 with an open problem"; the last part counts the built slices with an open problem and is absent at 0.
- **Drawer (A).** Kicker "Slice 12 · Bug fix". After parts and checks and before "Links", a block headed "Problems and bugs in this slice · 2 open" (12px/700, upper case, letter spacing 0.06em, `muted`), a plain list (padding left 18px, gap 4px): "Bug: app crashes on start on iOS 16 (found in the crash log of release 2.3.1)", "Problem: crash reporting misses cold starts (found while building part B)", that is the kind, the title and the `why` in brackets. The same block shows for a built slice. Each line still opens its item, as the problem card does today.
- **The rest (A).** The section is headed "Problems with no slice yet · 2"; its cards are as today, each with the dashed chip "No slice yet". The project's summary line and the header pill count only these.
- **Phone.** The same lines and labels in `BoardPhone.dc.html`; the drawer is full width. Sticky tabs and sizes are Slice 95's; the fourth tab is Slice 92's.

Chosen where the mock is silent: a built slice with two or more open problems reads "{n} open problems found in this slice", the planned card's line.

New strings (English only): "{n} open problems found in this slice", its singular, "1 open problem: {title}", " · {n} with an open problem", "Problems and bugs in this slice · {n} open", "Bug: …", "Problem: …", "Bug fix", "Problems with no slice yet · {n}".

**Plan changed to match the mock (2026-12-23):** the exact wording of the card line, the built card's line (it names the problem), the Built fold line, the drawer block and its place; the "Slice N planned" chip goes from the list, which now holds only problems with no slice ("Problems with no slice yet").

**A. Problems inside the slice**

**Touches, part A:** `src/domain/boardGroups.ts`, `src/api/boardDto.ts`, `src/api/board.ts`, `web/src/ProblemsSection.tsx`, `web/src/PlannedSection.tsx`, `web/src/DoneSection.tsx`, `web/src/Tile.tsx`, `web/src/Detail.tsx`, `web/src/planningText.ts`, `web/src/strings.ts`, `web/src/planning.css`, `web/src/model.ts`, `test/boardGroups.test.ts`, `e2e/planning.spec.ts`, `e2e/fixture.ts`

**Waits for:** none

- [ ] **A1.** `groupBoard` gives each slice its open bugs and problems and takes them out of the project's list (so the summary and header counts are of the rest); the board data carries them on the slice, with a `bug_fix` mark on a slice that has a bug under it and an open-problem count on a built slice.
- [ ] **A2.** The card line, the built card's line, the Built fold line, the drawer block, the "Bug fix" label and the heading "Problems with no slice yet", all as in *Design*, for planned and built slices.
- [ ] **A3.** Tests for the grouping (a problem with a slice on the board, with a slice not on the board, with none; a bug under a planned and under a built slice) and an e2e spec for the card line, the drawer list, the Built flag and the label.

**B. No second card**

**Touches, part B:** `src/domain/checks.ts`, `src/domain/boardGroups.ts`, `src/application/board.ts`, `src/mcp/instructions.ts`, `plugin/skills/agent-board/SKILL.md`, `test/upsert.test.ts`, `test/boardGroups.test.ts`, `test/pluginRules.test.ts`, `test/mcpInstructions.test.ts`, `CLAUDE.md`

**Waits for:** A (attached cards show through its grouping)

- [ ] **B1.** The rules text, changed in both places together (`test/pluginRules.test.ts` holds them equal).
- [ ] **B2.** The attach-by-title rule, one function: on a write it sets the parent; at read it places a stored parentless card under its slice. Tests: "Slice 12 B5: ..." attaches to slice 12 of the same project; a title naming a slice not on the board stays in "Problems with no slice yet"; a card that already has a parent is left alone; a title that only mentions a slice later in the text is left alone.
- [ ] **B3.** After the deploy, read the live board: how many bug and problem cards now sit inside a slice and how many remain with no slice (counts only, no titles). Written here. The root `CLAUDE.md` gets the one-copy line for the attach rule.

**Verification.**

- `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`.
- B3's live counts.
