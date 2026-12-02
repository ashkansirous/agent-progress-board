### Slice 74 — Consumption threads say what they were: task, role and helpers

*Built and merged 2026-12-02 (PR #263, 12c0d17); release pending batch; not yet verified on the live board (see Not yet verified).*

*Live check 2026-12-02 (plan-cleanup): the end-of-run batched release of origin/main 83f2780 called the deploy hook at 13:53:51Z; `wrangler deployments list` shows deployment 517c58cd at 13:55:10Z and `d1 migrations list DB --remote` reads "No migrations to apply" (0015 applied), so this slice is live. Its live page check stays in unverified.md.*

**Migrations:** `0015` (one nullable column, see Decision 2).

**Product:** agent-progress-board.

**Touches:** `src/domain/threads.ts`, `src/application/consumption.ts`, `src/application/ports.ts`,
`src/application/usage.ts`, `src/infrastructure/d1Repository.ts`, `src/mcp/schemas.ts` (`reportUsageShape`),
`src/api/consumptionDto.ts`, `migrations/0015_usage_label.sql` (new), `plugin/scripts/usage-tick.mjs`,
`plugin/scripts/usage-report.mjs`, `web/src/ConsumptionTable.tsx`, `web/src/ConsumptionChart.tsx`,
`web/src/consumptionApi.ts`, `web/src/strings.ts`, `docs/clients.md`, `test/threads.test.ts`,
`test/consumption.test.ts`, `plugin/scripts/usage-tick.test.mjs`, `e2e/consumption.spec.ts`,
`e2e/consumptionFixture.ts`, `src/application/suggestions.ts`, `src/application/fixes.ts`,
`plugin/scripts/usage-report.test.mjs`, `plugin/CLAUDE.md` (widened at the claim, premise check 2026-12-02: both
application files name threads through `taskInfo`; the sample dedup compare in `d1Repository.ts` leaves `label` out).

## Why

The owner, 2026-12-02, on the Consumption page: "why the thread only says a gibrish thread name, instead of saying
which task and which agent it was? for example, what the fuck was readthestupidtext/session-70214756-... laptop?! I
wouldnt know. It should say what it was doing, was it the orchestrator? the implementor ? the reviewer or what! and
what was the task it was implementing. this is not useful at all".

Grounding (2026-12-02, origin/main 9580c3f):
- A thread is named by the title of the item whose key equals the thread key (`namesOf`,
  `src/application/consumption.ts:110-113`). The thread key is `<project>/session-<id>`, but a session's card is
  `<project>/task-<id>` or `<project>/slice-<N>`, so most threads never match and show the raw key.
- Each usage sample already carries `task_key` (the card the session reported, else the session key;
  `plugin/scripts/usage-tick.mjs:383-401`) and `agent_kind` (a helper's agent type from its `.meta.json`, else `main`;
  `plugin/scripts/usage-report.mjs:184`, `usage-tick.mjs:401`). Both are stored and never read back by the page.
- `threadOf` folds helpers (`/agent-<id>`) into their parent, so the reviewer or builder use is not visible.
- Nothing sends a session title or first prompt. Claude Code gives hooks `session_title` only for a custom title
  (SessionStart and UserPromptSubmit input; docs, hooks page) and no field or env var telling a hook it runs under
  `claude -p`. The transcript's own records carry `"entrypoint":"cli"` or `"sdk-cli"` (read 2026-12-02 from a local
  transcript; not documented, so it is a hint, never required).
- Slice 68's *Follow-ups* already noted "the session label the client sent ... does not exist yet"; this slice builds it.

## Decisions (owner's "plan it" on the recommended design, 2026-12-02)

1. **Name, never the key.** A thread's name is, in order: the title of the card its newest sample's `task_key` points to
   (when that key is not the session key itself); else the title of the item whose key equals the thread key; else the
   label the client sent (Decision 2); else "Unnamed session" plus the short id (first 8 characters). The raw key is
   never the shown name; it stays in the tooltip/title attribute. One function, `threadNameOf` in
   `src/domain/threads.ts`.
2. **The client sends a label.** `report_usage` gains an optional `label` (string, at most 120 characters): the
   session's custom title (`session_title`) when set, else the first 80 characters of its first user prompt, one line,
   with slash-command wrappers removed (`/build-all wave 6` stays readable). Stored in a new nullable column
   `usage_samples.label` (migration 0015); the page reads the newest non-null label per thread. It is reported data,
   not derived.
3. **Role.** Each thread shows a role word. For a main session: the env var `AGENT_BOARD_ROLE` when set (any short text,
   at most 40 characters, sent as `agent_kind`; a night driver sets it, e.g. "night wave", "housekeeping"), else
   "headless session" when the transcript's first record says `"entrypoint":"sdk-cli"`, else "chat". For a helper: its
   agent type as already sent (`agent_kind`), e.g. "code-review-pass", "implement-slice". `docs/clients.md` documents
   `AGENT_BOARD_ROLE`. No owner project names or agent lists in the repo: the role is shown as sent.
4. **Helpers under their thread.** The thread row stays the sum (Slice 68 rule unchanged: `threadOf` folds helpers).
   The table row opens to list each helper: role, its description when the helper's `.meta.json` has one (else none),
   tokens and share of the thread. The chart keeps one line per thread.
5. **Environment** stays under the name as today (e.g. "laptop").

## Work

- [x] A. Board: migration 0015, `label` in `reportUsageShape` and the sample write; `threadNameOf` and the helper
      breakdown (`helpersOf`) in `src/domain/threads.ts`; `namesOf` replaced by a read of the newest `task_key`,
      `label` and `agent_kind` per thread; DTO gains `role`, `helpers: {key, role, description, tokens, share}[]`.
- [x] B. Plugin: `usage-tick.mjs` sends `label` (custom title, else first prompt start) and the main session's role
      (`AGENT_BOARD_ROLE`, else entrypoint hint, else "chat"); helpers keep their agent type.
- [x] C. Page: name and role in the chart legend and table; a row expands to its helpers; strings in `strings.ts`;
      the loading state rule unchanged.
- [x] D. Tests: unit for `threadNameOf` order (task card, own card, label, fallback, never the key) and helpers;
      plugin test for the label and role; e2e for the expanded row.

## Verification

- `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`.
- After the release: `/api/consumption?range=window` on the live board lists no thread whose name starts with
  `<project>/session-`, and each thread has a role; a night session started with `AGENT_BOARD_ROLE` shows that role.

*Changed while building:*
- The main session's role is not read from the tick's own environment (review high #1 showed that labels every session on the machine alike). A new SessionStart and UserPromptSubmit hook, `plugin/scripts/hooks/session-identity.mjs`, stores each session's role (its own `AGENT_BOARD_ROLE`) and `session_title` per session; the tick reads them from there.
- `maskSecrets` is applied to the label, the session title and the helper description before they are sent.
- Old samples with `agent_kind` `main` are folded into `chat` at read (`kindOfSample` in `src/domain/usage.ts`), so the cost table by kind does not split one session's use across two rows.
- A card key whose card is gone shows its last part (`shortKeyOf` in `src/application/fixes.ts`), not "Unnamed session"; the unnamed fallback is for session keys only.
- The helper rows open and close from a toggle in the table row.

*From review:* (`reviews/pr-263-high.md` and `reviews/pr-263-medium.md`)
- High pass: findings 1, 2, 3, 5, 6, 7, 8 fixed; #4 left in pass 1 (below), then fixed by medium #2 (a state
  saved before the hint fields gets its file head read once, `takeHeadHints` in `plugin/scripts/usage-report.mjs`).
- Medium pass: findings 1, 2, 3, 4, 5, 8, 9 fixed; #6 and #7 left (below).
- Skipped #4 (`reviews/pr-263-high.md`): "Label, title and entrypoint come only from newly scanned bytes." - only sessions already scanned before the release lack a label, and Decision 1's Unnamed session fallback covers them until they end.
- Skipped #6 (`reviews/pr-263-medium.md`): "Role, label and task come only from in-range deltas." - label and role travel with every sample the tick sends, and the view names a thread only from rows that hold use in the range.
- Skipped #7 (`reviews/pr-263-medium.md`): "A label or role change does not change signatureOf(totals), so a rename after the last token use is never reported." - a rename with no new token use adds no cost to show, and the next report with use carries the new label.
- Skipped #6 (`reviews/pr-263-check.md`): "Title comes only from input.session_title; nothing in repo or tests shows Claude Code sends it to SessionStart/UserPromptSubmit (test feeds a hand-made input)." - the slice's grounding read the Claude Code hooks docs on 2026-12-02: `session_title` is in the SessionStart and UserPromptSubmit input, and the hook treats it as optional.
- Check passes (`reviews/pr-263-check.md`, `reviews/pr-263-check2.md`): in check, findings 1, 3, 4 and 5 were fixed and #2 was reverted by check2 #1, #2 and #4 (the masking stays strict; a label is cut to 1024 characters before the mask); in check2, all 7 were fixed (the identity file's age restarts only for a session whose transcript grew; one `foldedKind`).
- Check 3 (`reviews/pr-263-check3.md`): findings 1, 2, 3 fixed (a word the 1024 cut lands inside is dropped before the mask; a helper's role needs `agentKind !== null` and `foldedKind`; a session counts as grown only when its file already had a stored offset).
- Skipped #4 (`reviews/pr-263-check3.md`): "The series-name fold dedups again with an inline Set and NUL-joined key, while src/application/usage.ts:317 folds and dedups with `foldedKind`." - the repository calls `foldedKind` and only de-duplicates the folded names with a Set, so the fold itself still has one copy.
- Skipped #5 (`reviews/pr-263-check3.md`): "`touchIdentity` sets atime and mtime from its `now` (default Date.now()); `runLocked` does not forward the tick's `now`." - a machine asleep for over 24 h loses the identity file, and Decision 1's Unnamed session fallback covers that thread until the next prompt rewrites the file.
- Check 4 (`reviews/pr-263-check4.md`): no important finding; its four nits were left (below).
- Skipped #1 (`reviews/pr-263-check4.md`): "A session whose transcript is scanned for the first time, or whose state entry was pruned, gets no identity touch." - counting first-seen files touched long-ended sessions after a state reset (check 3 #3); such a session falls back to Decision 1's Unnamed session until its next prompt rewrites the file.
- Skipped #2 (`reviews/pr-263-check4.md`): "`touchIdentity` revives an identity file already older than 24 h (it only resets mtime)." - a resumed session keeps its session id, so the role and title it revives are still that session's own.
- Skipped #3 (`reviews/pr-263-check4.md`): "A legacy 'main' kind now folds to 'chat' where role used to be null." - a legacy main session had no role hint, and Decision 3 names such a session's role "chat".
- Skipped #4 (`reviews/pr-263-check4.md`): "a leading word over 1024 chars makes the label empty and it falls back to `state.prompt`; untested." - one 1024-character word is no readable label, so the fallback is the wanted result and the mask stays strict.

#### For CLAUDE.md (lifted 2026-12-02)

- A thread's shown name is only `threadNameOf` in `src/domain/threads.ts`; never show the raw key (Slice 74: docs/plan/slices/74-threads-say-what-they-were.md).
- `maskSecrets` is the one mask for labels, session titles and helper descriptions; never send one unmasked (Slice 74: docs/plan/slices/74-threads-say-what-they-were.md).
- A legacy `agent_kind` `main` is folded into `chat` only by `foldedKind` (`src/domain/usage.ts`; `kindOfSample`, the series names, the colour order and a thread's role all use it) (Slice 74: docs/plan/slices/74-threads-say-what-they-were.md).

#### Not yet verified

- [chrome] After the release, `/api/consumption?range=window` lists no thread named `<project>/session-...`, and each thread has a role (check run by the live-checks run).
- [session] A session started with `AGENT_BOARD_ROLE` shows that role on the page.
