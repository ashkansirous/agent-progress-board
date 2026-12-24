### Slice 95 — Every page matches its phone artboard at 412 px, with the tabs sticky at the top

*Planned.*

**Untried:** none

**Touches:** `playwright.config.ts`, `web/src/ViewTabs.tsx`, `web/src/strings.ts`, `web/src/styles.css`, `web/src/board.css`, `web/src/active.css`, `web/src/usage.css`, `web/src/setup.css`, `web/src/session.css`, `web/src/planning.css`, `web/src/parts.css`, `e2e/phone.spec.ts` (new), `e2e/board.spec.ts`, `e2e/active.spec.ts`, `e2e/setup.spec.ts`, `CLAUDE.md`

**Why.** Owner, 2026-12-23 (request copied in `docs/design/README.md`): "Phone: every page must match its phone artboard at 412 px wide, with the four tabs sticky at the top. Add e2e runs at that size." The phone artboards are `BoardPhone.dc.html`, `BoardPhoneDrawer.dc.html`, `ActivePhone.dc.html`, `UsagePhone.dc.html`, `MeasuresPhone.dc.html` and `SetupPhone.dc.html`, all 412 px wide; `canvas.json` `notes.about` says the pages are fluid, so a wider phone only gets more room.

Read 2026-12-23 from `origin/main` (`05d4886`):

- `playwright.config.ts` runs a desktop project at 1440x900 (light) and a phone project at 390x844 (dark). Nothing runs at 412 px.
- The tabs are not sticky: no `sticky` in any `web/src/*.css`; `.view-tabs` is in `web/src/usage.css`.
- The Setup page has no tab bar (`web/src/SetupPage.tsx` draws none); it has "Back to the board", as `SetupPhone.dc.html` does.

**Decisions.**

- Owner, 2026-12-23, to "replace 390 with 412, or run both sizes": "1- ok" (the suggested answer: 412 px replaces 390 px).
- Decided by the planning session, 2026-12-23: the phone project is 412x915, the size of the full-screen phone artboard (`BoardPhoneDrawer.dc.html`). The Usage and Measures pages get their phone layout in their own slices (93 and 92); this slice makes the pages that exist today match and adds the run that checks every page, so a page added later is checked from its first merge.
- The mock wins over this text wherever they differ (`#### Design`, below).

#### Design (phone mocks: every `*Phone*.dc.html`, `BoardStates.dc.html`, `WorkStates.dc.html`, added 2026-12-23)

Six phone frames at 412 px, all dark, and the two states sheets; they agree with the work below. The file lines are in the sections table of `docs/design/README.md`; each value not listed here is read from the artboard of that page. No palette key is added. The canvas draws no browser bar to build.

- **Tab bar** (`BoardPhone`, `ActivePhone`, `UsagePhone`, `MeasuresPhone`): `position: sticky; top: 8px; z-index: 2`, 1px `hairline` border, `tabBg`, padding 4px, radius 12px, gap 4px. Every tab `flex: 1`, min height 44px, padding 0 8px, radius 9px; the picked one `tabOn`, `text`, 600; the others `sub`, 500. The second tab reads "Active" on the phone (desktop "Active work"), with its count pill (12px/600, padding 0 7px, `text` on `page` inverted as today). On the desktop the tabs are also at least 44px high.
- **Which tabs.** The mock draws four; this slice styles the tabs the page has when it is built ("Usage" arrives merged with Slice 93, "Measures" with Slice 92).
- **Page padding:** Board and its drawer 16px 14px 40px; Active work 16px 12px 40px; Usage and Measures 12px 12px 40px; Setup 16px 14px 40px.
- **Board** (`BoardPhone.dc.html`): "Needs you · N" for all projects first; inside a project its "Needs you · N" heading says "Its question is at the top of the page."
- **Drawer** (`BoardPhoneDrawer.dc.html`, 412x915): full width and height over the page and over the tab bar, padding 24px, a 44x44 Close button, scrim behind (`scrim`). The file's title "Finding detail, phone" is canvas furniture.
- **Setup** (`SetupPhone.dc.html`): no tab bar; "Back to the board" (min height 44px) above the h1.
- **States** (`BoardStates.dc.html` line 19, `WorkStates.dc.html` line 19): the loading, empty and failed texts and the 44px "Retry" button, as they read there, in one column at this width.

New strings (English only): "Active" for the phone tab.

**Plan changed to match the mock (2026-12-23):** the tabs stick 8px below the top, not flush; they share the width evenly; the phone label is "Active"; Setup keeps no tab bar ("on every page" means every page with tabs).

**Work.**

- [ ] 1. The phone project in `playwright.config.ts` becomes 412x915; every existing phone test passes at that size.
- [ ] 2. The tab bar as in *Design* on every page that has it: sticky 8px below the top on the phone, tabs of equal width, "Active" as the second label; the drawer still opens full screen above it.
- [ ] 3. Board and its full-screen card detail match `BoardPhone.dc.html` and `BoardPhoneDrawer.dc.html` (Needs you first).
- [ ] 4. Active work, Setup and the loading, empty and failed states match `ActivePhone.dc.html`, `SetupPhone.dc.html`, `BoardStates.dc.html` and `WorkStates.dc.html` at 412 px.
- [ ] 5. `e2e/phone.spec.ts`: for every tab and for Setup, at 412 px, the page does not scroll sideways and each touch target the mock shows is at least 44 px; on every tab the bar stays 8px below the top after a scroll to the bottom. A new tab fails this spec until it is listed in it.

**Verification.**

- `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`.
- After the deploy, the owner's phone is not asked for: the e2e run at 412 px is the check; what only a real phone shows goes to `docs/plan/unverified.md`.
