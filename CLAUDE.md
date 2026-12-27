# agent-progress-board

Cloudflare Worker + D1 board of agent work progress. Plan: [plan.md](plan.md), slices in
`docs/plan/slices/`.

## Rules

- **Public repo, private data.** No project names, item data, hostnames, account ids or
  tokens in the repo. Item types, colours and projects come from config; examples use
  made-up projects. Secrets come from the secrets store, never a file in git. This covers
  `plan.md` and `docs/plan/`: never copy the owner's private config repo paths, line numbers or other project names here.
- **Reporters fail open.** Any client that writes to the board (CLI, hook, skill) must never
  block or fail the caller: short timeout, swallow errors, exit 0. One exception: `sync-docs.mjs` run as a CLI
  exits 1 when `plan.md` is missing or unreadable.
- **One contract: MCP.** Every capability is an MCP tool on the one `/mcp` endpoint, and every
  tool calls the application layer (one upsert keyed by a stable `key`). No public REST write
  path; the board page's read route calls the same application functions.
  Clients for Claude Code live in `plugin/` (marketplace in `.claude-plugin/marketplace.json`); `docs/clients.md`
  is the guide for other clients. The reporting rules text exists once, in `src/mcp/instructions.ts`, mirrored
  between the BEGIN/END RULES markers of `plugin/skills/agent-board/SKILL.md` and held equal by
  `test/pluginRules.test.ts`; change both together. `plugin/` holds no owner data and no version (public repo)
  (Slice 20: docs/plan/slices/20-plugin-connect.md).
- **Usage is per Claude account.** The plugin takes an `account` option (a short label, never an email or id); empty, it is the config folder's name (`.claude` is `default`, `.claude-b` is `b`). Every usage sample and cap reading carries `account`, cap windows are evaluated per (account, plan, window kind), and both unique identities (`cap_readings`, `usage_samples`) lead with `account`; the combined view is a sum of room left per account, never a blended percentage (Slice 86: docs/plan/slices/86-per-account-usage.md).
- **The design is in `docs/design/`.** Read every visual value (colour, size, spacing, copy)
  from those files ([README](docs/design/README.md)); never guess one and never fetch the
  design from outside the repo.
- **Read-mostly.** The board shows work; editing, assigning and planning stay in the repos.
- **No gate bypass.** The E2E page mode exists only under the env flag `playwright.config.ts`
  sets; never add a local or production path that skips the Access check in
  `src/api/access.ts` (Slice 2: docs/plan/slices/02-tile-board.md).
- **Deploys only through the pipeline** (merge to `main`), never `wrangler deploy` from a
  shell. A night's merges carry the skip marker and reach the Worker only through the batched release's deploy hook;
  which changed files count as a Worker change is `workerPaths` in `.claude/merge-gate.json`, so a new folder that
  changes what `npm run deploy:ci` builds is added there too.

- **A project name sent to the board is resolved by `resolveProject` in `src/config.ts`** against `BOARD_CONFIG.projects` ids and aliases; a new tool that writes or filters by project goes through it (write tools: before any write), never storing the raw name (Slice 89: docs/plan/slices/89-canonical-projects.md).
- **`projectSlug()` in `plugin/scripts/report-progress.mjs`** returns null when git fails or the repo's common dir is not `.git`; every caller skips the report and never falls back to the folder name (Slice 89: docs/plan/slices/89-canonical-projects.md).

- **This repo has no PR checks** (only Workers Builds on a push to `main`): tell a merge agent so it does not wait
  ([note](docs/plan/notes/2026-11-16-1402-feedback-loop.md)).

## Commands and layout

- `npm run lint`, `npm run typecheck`, `npm test` (Vitest in the Workers pool, local D1).
- Layers: `src/domain` (pure rules), `src/application` (use cases, port), `src/infrastructure` (D1),
  `src/mcp` (tools, schemas; no rules), `src/api` (routing, auth).
- A second `npm run test:e2e` beside another worktree's sets `E2E_PORT` (e.g. 4174); a busy port fails at start. Scratch files go under `tmp/` (lint ignores it) (Slice 17:
  docs/plan/slices/17-test-isolation.md).
- `npm run test:e2e` (Playwright, headless, faked `/api/board`), `npm run dev`. `web/` is the
  page (string table, palette from config), `e2e/` the Playwright tests, `scripts/seed.ts` the
  seed script (Slice 2: docs/plan/slices/02-tile-board.md).
- TypeScript is pinned to 6.0.x: typescript-eslint 8.72 rejects 7.x as a peer. Vitest uses
  `@cloudflare/vitest-plugin` (the renamed pool), not `@cloudflare/vitest-pool-workers`.
- MCP is stateless: a new `McpServer` and transport per request, no sessions, no Durable
  Objects. See [Slice 1](docs/plan/slices/01-items-api.md) *Decisions*.
- Auth on `/mcp` runs through the OAuth provider in `src/api/oauth`; bearer tokens enter by its
  external-token hook, and every OAuth-issued token is the owner's write scope without `sync_snapshot`
  (`scopeOfCaller` in `src/api/oauth/provider.ts`, the one mapping; `allows` in `src/domain/scope.ts`).
  Never add a second auth path (Slice 16: docs/plan/slices/16-chat-reports.md; Slice 5:
  docs/plan/slices/05-remote-mcp.md).
- The default export in `src/index.ts` stays a plain object with `fetch` and `scheduled`
  (Slice 5: docs/plan/slices/05-remote-mcp.md).
- The stale rule exists twice: `isExpired` in `src/domain/stale.ts` and the `EXPIRED_ROWS` SQL in
  `src/infrastructure/d1Repository.ts`. `test/stale.test.ts` holds them equal; change both
  (Slice 7: docs/plan/slices/07-stale-detection.md).
- Usage state is derived at read: the tables hold only what was reported; windows, verdicts and restarts come from
  `src/domain/cap.ts` and `src/domain/usage.ts`; never store a derived value (Slice 8:
  docs/plan/slices/08-usage-reports.md).
- Every stored time is normalised to UTC ISO in the application layer; `SAMPLES_FROM` and `THIN_ROWS` rely on it and
  `test/usageTools.test.ts` asserts their query plans (Slice 8: docs/plan/slices/08-usage-reports.md).
- Cap cost is derived at read: the fit in `src/domain/capCost.ts` runs per request on the full
  history and is bounded (round caps at the top of the file, timing test in
  `test/capCost.test.ts`); never store weights or multipliers (Slice 9:
  docs/plan/slices/09-cap-cost-estimate.md).
- A cost that includes a model with no fitted weight is null (dash), never 0 (Slice 9:
  docs/plan/slices/09-cap-cost-estimate.md).
- "Working now" is one rule, `isWorkingNow` in `src/domain/steps.ts`, which uses `isHeartbeatExpired` from
  `src/domain/stale.ts`; never add another copy (Slice 10: docs/plan/slices/10-task-steps.md).
- The open item's address is `#/open/<key>` and the drawer follows the address (Slice 10:
  docs/plan/slices/10-task-steps.md).
- Parts come from the documents (`in_doc_sync`); only those count in a slice's list and bar. The rule is in
  `src/domain/parts.ts` (Slice 11: docs/plan/slices/11-slice-parts.md).
- The shown status of a slice with an active part is derived at read (`shownStatusOf`), never stored (Slice 11:
  docs/plan/slices/11-slice-parts.md).
- The Worker returns `parent_slice` as data; the page builds the text (Slice 11: docs/plan/slices/11-slice-parts.md).
- Session expiry is `SESSION_AGENT` / `SESSION_STALE_AFTER_MINUTES` in `src/domain/stale.ts`, kept equal to
  `EXPIRED_ROWS` by `test/stale.test.ts`; change both together (Slice 13: docs/plan/slices/13-session-cards.md).
- The question-clearing rule lives only in `answersQuestion` in `src/domain/upsert.ts`; never copy it
  (Slice 13: docs/plan/slices/13-session-cards.md).
- The board's grouping rule is one function, `groupBoard` in `src/domain/boardGroups.ts`; the page never regroups
  (Slice 14: docs/plan/slices/14-checks-in-slice.md).
- Item validation (key prefix, parent in the same project, check needs a slice parent, at most 100 checks) is only
  `itemProblem` in `src/domain/checks.ts`, used by `sync_snapshot` (skips) and `report_progress` (refuses) (Slice 14: docs/plan/slices/14-checks-in-slice.md).
- The fold rule lives only in `resolveOpen` (`web/src/foldRules.ts`); the page never regroups: the order of
  "Needs you" comes from the server's `needs_you` (Slice 15: docs/plan/slices/15-project-blocks.md).
- Chat and Design growth is placed only in `placeInWindows` in `src/domain/capCost.ts`; the windows are derived at
  read from session cards, never stored (Slice 16: docs/plan/slices/16-chat-reports.md).
- The reporting rules an MCP client receives are one constant, `SERVER_INSTRUCTIONS` in `src/mcp/instructions.ts`,
  built from the domain constants; `docs/clients.md` tells chat users to copy it from the `initialize` result, never a
  hand copy (Slice 18: docs/plan/slices/18-agent-setup.md).
- The chat instruction text reaches the owner only through `GET /api/chat-text` behind the Access check
  (`src/api/chatText.ts`), read from `SERVER_INSTRUCTIONS` and `CHAT_PREFACE`; never a hand copy in `web/` or docs
  (Slice 19: docs/plan/slices/19-chat-text.md).
- The e2e output folder is per port (`test-results/<port>`, `playwright.config.ts`). Loading-delay tests use
  `e2e/loadingClock.ts` (clock installed before `goto`); never a wall-clock wait (Slice 38:
  docs/plan/slices/38-steady-browser-tests.md).
- A done slice with at least one open check is Built: `BOARD_WHERE` in `src/infrastructure/d1Repository.ts` keeps it on
  the board, `groupBoard` in `src/domain/boardGroups.ts` derives the `built` list, and nothing about it is stored (Slice 42:
  docs/plan/slices/42-built-not-in-progress.md).
- The key cool-down (10 s) is only `guardedKeys` in `src/api/access.ts`, classified by where the error came from (the key getter), never by error class (Slice 37: docs/plan/slices/37-access-and-grants.md).
- "All kinds" weighting while the current weekly window is under 24 hours old uses the last full window's mix, chosen only
  by `chooseMixWindow` in `src/domain/capCost.ts`; `mix_source` is derived at read, never stored, and the page never picks
  the window (Slice 26: docs/plan/slices/26-mix-after-reset.md).
- Unlabelled usage rows are folded into the busiest named environment at read (`withBaseEnvironment` in
  `src/application/usage.ts`, pinned by `usage.baseEnvironment`); the "No label (main machine)" string shows only while no machine is named (Slice 28: docs/plan/slices/28-cloud-usage.md).
- The usage buckets are built once, in real time, by `bucketsBetween` in `src/domain/usage.ts`; the page draws the
  Worker's `{key, start, end}` list as sent and never rebuilds it, and positions come from `xOfMoment`. Every surface
  asks one offset rule, `offsetForZone`, for the zone's offset at each moment (Slice 35:
  docs/plan/slices/35-usage-page-fixes.md).
- `list_open` and `get_item` replies are cut at 50,000 characters (Claude Code's own text-result limit) only by
  `cutReply` in `src/mcp/tools.ts`; it never clips ids or times, and its note names the first dropped key. Never add a
  second cut (Slice 32: docs/plan/slices/32-questions-and-rules.md).
- The board's loading state ends only through `settle()` in `web/src/boardStore.ts`; never write `loading` or `slow`
  anywhere else (Slice 36: docs/plan/slices/36-board-page-fixes.md).
- Every write of `items.steps` goes through `saveStepsReport` in `src/application/board.ts` (compare-and-swap); never add a
  second write path (Slice 39: docs/plan/slices/39-step-tree.md).
- Step ids are resolved only by `resolveIds` in `src/domain/steps.ts`; never generate or reuse ids elsewhere (Slice 39:
  docs/plan/slices/39-step-tree.md).
- The event insert is bound to its own write by `changes() > 0` in `src/infrastructure/d1Repository.ts`; keep the two
  statements adjacent in the batch (Slice 39: docs/plan/slices/39-step-tree.md).
- What a check shows and counts is `isShownCheck` / `isCountedCheck` in `src/domain/checks.ts`; `OPEN_CHECK_OF` in
  `src/infrastructure/d1Repository.ts` is built from the counted statuses; never a third copy. Retyping a live key is
  refused only in `itemProblem` (Slice 33: docs/plan/slices/33-sync-and-checks-rules.md).
- A status report applies only when its time is at or after `live_status_at` (`NEXT_STATUS` in
  `src/infrastructure/d1Repository.ts`); `heartbeat_at` and `updated_at` keep the later time. A status-less report moves
  `live_status_at` only when it revives, with the same condition. Never compare a status with `heartbeat_at` (Slice 34:
  docs/plan/slices/34-storage-queries.md).
- The waiting-card close rule (no slice or part parent, not doc-synced, 24 h) exists twice: `isWaitingClosable` in
  `src/domain/stale.ts` and the cron query `WAITING_ROWS` in `src/infrastructure/d1Repository.ts`. `test/stale.test.ts`
  holds them equal; change both (Slice 34: docs/plan/slices/34-storage-queries.md).
- `SYNC_EVENT` is bound by `changes() > 0` and kept adjacent to its upsert, like `INSERT_EVENT`; never insert an event
  outside that binding (Slice 34: docs/plan/slices/34-storage-queries.md).
- A working card is an in_progress (or stale) item with an outcome, or agent "session": one rule, `isSessionItem` in
  `web/src/cards.ts`; never a second copy (Slice 41: docs/plan/slices/41-tasks-with-outcome.md).
- An owner step (a waiting item from `ownerItem` with no `needs_you`) is recognised only by `isOwnerStep` in
  `web/src/cards.ts`; never a second copy (Slice 43: docs/plan/slices/43-owner-cards-read-right.md).
- `<board address>` is resolved only at read on the page (`resolveBoardAddress` / `fillBoardAddress`), never stored: the
  host name stays out of the repo and the items (Slice 43: docs/plan/slices/43-owner-cards-read-right.md).
- The owner-step title rule (`**You:** <action> | <steps>` into `Slice N: <action>` plus details) is only `ownerTitleFields` (`plugin/scripts/sync-docs.mjs`), the steps text only `ownerStepDetails` (`web/src/cards.ts`). One card per slice: all `**You:**` lines of a block are one item `<project>/slice-<N>/owner` (several lines: title `Slice N: <k> things for you: ...`, one bullet each in `details_md`, only `ownerGroupFields`), and an owner line under a `## ` section whose lead line says Parked sends none (Slice 519, ReadTheStupidText). One English string table, no locale picking (Slice 44:
  docs/plan/slices/44-english-only-owner-steps.md).
- A doc-synced waiting item's `details_md` follows the document line: a non-null value replaces it, null clears it. The rule is `detailsOf` in `src/domain/docSync.ts` (Slice 45: docs/plan/slices/45-night-1602-follow-ups.md).
- Board freshness after a page arrival is `isFreshLoad` / `isFreshData` in `web/src/boardState.ts`, from the `settles`
  count; never a time-based reuse window (Slice 47: docs/plan/slices/47-open-follow-ups.md).
- The archive rules live only in the write statements of `src/infrastructure/d1Repository.ts` (`ARCHIVE_ROWS`, `SYNC_*`, `UPSERT_ITEM`, `PURGE_*`). The archive filters live in `BOARD_WHERE`, `EXPIRED_ROWS`, `WAITING_ROWS`, `OPEN_CHECK_OF` and `SESSION_WINDOWS`, and in their twins in `src/domain/stale.ts`; a new read of items adds `archived_at IS NULL`. The 30 days: `ARCHIVE_KEEP_DAYS` (`src/domain/archive.ts`) (Slice 50: docs/plan/slices/50-batch-and-archive.md).
- `docHash` has one board copy (`src/domain/docSync.ts`) and one plugin copy (`plugin/scripts/sync-docs.mjs`), held equal by `test/docHash.test.ts`; change both (Slice 50: docs/plan/slices/50-batch-and-archive.md).
- Slice 51 rules, one copy each (never a second): step-time source precedence (observed, reported, stamped) only `betterTime` (`src/domain/steps.ts`, used by `saveStepsReport`); "blocked on the owner" only `ownerBlockedSteps` (`src/domain/stepTypes.ts`); a hook report's children only `hookStepsInput` (`src/domain/steps.ts`: the hook owns only `agent-` rows, its list is the whole list);
  the done-slice keep rule (a done slice with a counted check stays done) only `keepsDoneForChecks` (`src/domain/docSync.ts`); blocked colours only from the palette (`needFg` / `bugFg`) (docs/plan/slices/51-blocked-steps-true-times.md).
- Mirrored task rows (id prefix `TASK_ROW_PREFIX`, `src/domain/steps.ts`) are owned only by hook reports; their step-limit fit is only `fitMirroredRows`. Plugin side: `plugin/CLAUDE.md` (Slice 53: docs/plan/slices/53-task-tools-steps.md).
- A step's cost line shows only through `costRefOfStep` (`src/domain/steps.ts`); rows have one writer each (`stepRuns.ts`) (Slice 54: docs/plan/slices/54-step-cost.md). A running step's cost is only `running_cost` via `keptRunningCost`, never a `step_runs` row (Slice 62: docs/plan/slices/62-running-step-cost.md).
- Step `process`/`counts` keep/clear is only `keptProcess`/`keptCounts` (`src/domain/steps.ts`); a run is only `runStepsOf` (`src/domain/processStats.ts`) (Slice 55: docs/plan/slices/55-process-keys.md).
- A step's budget breach is derived at read only by `breachOf` (`src/domain/budgets.ts`); page pick only `firstBreach` (`web/src/stepsText.ts`); never stored (Slice 56: docs/plan/slices/56-process-budgets.md).
- The cap-cost evidence floor (`evidenceIndexes`, `thinModels`) and the own-cap split (`ownCapModels` in `src/domain/cap.ts`, `ownCapKinds` / `fitOwnCap`) live only in `src/domain/capCost.ts`; never copied (Slice 67: docs/plan/slices/67-believable-cap-cost.md).
- `usage.capCost.fitFrom` filters history before `buildStretches` (`fromFitStart` in `src/domain/capCost.ts`) and deletes nothing (Slice 67: docs/plan/slices/67-believable-cap-cost.md).
- The "Untracked use" row reuses `UntrackedRow` / `PhoneUntracked` (`web/src/CapCostSection.tsx`) (Slice 67: docs/plan/slices/67-believable-cap-cost.md).
- Model prices are matched only by `priceOf` in `src/domain/prices.ts`; never a second copy (Slice 67: docs/plan/slices/67-believable-cap-cost.md).
- The revive rule is `endsArchived` / `isRevived` / `archivedAtAfterWrite` in `src/domain/docSync.ts`, mirrored by `SYNC_REVIVE` / `RESTORE_EVENTS`; `test/archive.test.ts` holds them equal (Slice 58: docs/plan/slices/58-archive-follow-ups.md).
- When a step entered blocked is only `blocked_at`, stamped by the server (`steps.ts`); `ownerBlockedSince` reads it, never `started_at` (Slice 59: docs/plan/slices/59-step-and-sync-rule-follow-ups.md).
- The page's Built word comes only from the server's `built` list (`groupBoard`); the page never derives Built (Slice 59: docs/plan/slices/59-step-and-sync-rule-follow-ups.md).
- `hasStoredOpenCheck` (`src/domain/docSync.ts`) twins `OPEN_CHECK_OF` (`src/infrastructure/d1Repository.ts`), both on `isCountedCheck`; `test/batch.test.ts` holds them equal (Slice 59: docs/plan/slices/59-step-and-sync-rule-follow-ups.md).
- A thread is only `threadOf`, ranked only by `compareRank` (`src/domain/threads.ts`) (Slice 68: docs/plan/slices/68-consumption-by-thread.md).
- A fix's impact is only `impactOf` (`src/domain/impact.ts`); "applied" is derived at read from the `fixes` table; `report_fix` is idempotent by key, fix time is GitHub's `mergedAt` (Slice 69: docs/plan/slices/69-fix-marker-and-impact.md).
- Suggestions: chosen only by `suggestionsOf`, scored only by `pointsOfSuggestion` (`src/domain/suggestions.ts`); open statuses only `OPEN_FINDING_STATUSES`. `SUGGESTION_CARDS` reads archived cards on purpose. Plugin key and fence name are twins (`test/suggestions.test.ts`) (Slice 70: docs/plan/slices/70-optimiser-savings-in-tokens.md).
- Week forecast only `forecastOf` (`forecast.ts`) (Slice 71: docs/plan/slices/71-week-forecast.md).
- Applied suggestion rows come only from `appliedInWindow` (`src/application/fixes.ts`); prediction unit only `savingUnitOf`, before rate `beforeRatesOf`, tokens to points `pointsOfUse` (`impact.ts`) (Slice 72: docs/plan/slices/72-suggestions-in-the-page.md).
- A step's `generated_id` is set only by `generatedMark` / `placeIds` in `src/domain/steps.ts` (Slice 73: docs/plan/slices/73-slice-59-check-pass-follow-ups.md).
- The chat thread split (per-session threads, clipped weights, per-environment remainder) is only `chatThreads` / `sessionWeights` / `clipToRange` in `src/application/consumption.ts` (Slice 73: docs/plan/slices/73-slice-59-check-pass-follow-ups.md).
- A thread's shown name is only `threadNameOf` in `src/domain/threads.ts`; never show the raw key (Slice 74: docs/plan/slices/74-threads-say-what-they-were.md).
- `maskSecrets` is the one mask for labels, session titles and helper descriptions; never send one unmasked (Slice 74: docs/plan/slices/74-threads-say-what-they-were.md).
- A legacy `agent_kind` `main` is folded into `chat` only by `foldedKind` (`src/domain/usage.ts`), used by `kindOfSample`, the series names, the colour order and a thread's role (Slice 74: docs/plan/slices/74-threads-say-what-they-were.md).
