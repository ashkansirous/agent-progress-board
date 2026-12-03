### Slice 75 — Review follow-ups still open in Slices 29, 44, 60, 65, 69, 70 (low)

*In progress (wave 2026-12-03), draft PR.*

**Product:** Shared (board and plugin)

**Touches:** `plugin/scripts/step-cost.mjs`, `plugin/scripts/hooks/background-agents.mjs`, `plugin/scripts/hooks/session-done.mjs`, `plugin/scripts/optimiser/detectors.mjs`, `src/mcp/schemas.ts`, `src/mcp/tools.ts`, `src/domain/stepTypes.ts`, `src/application/fixes.ts`, `src/application/board.ts`, `src/domain/impact.ts`, `src/domain/docSync.ts`, `web/src/SessionCards.tsx`, `web/src/cards.ts`, `plugin/hooks/hooks.json`, `plugin/scripts/step-cost.test.mjs`, `migrations/0016_*.sql`, and the tests beside each.

**Migrations:** 0016

Each item was re-read on origin/main on 2026-12-02 and is real and low (no crash, data loss, security, privacy or loading defect). Source lists stay in the named slice files.

- [x] 1. Slice 65 9a: `withCosts` (`plugin/scripts/step-cost.mjs`, ~518-550) and `overlayRoot` (`background-agents.mjs`) assign tasks separately; share one assignment or add a repeated-label test.
- [x] 2. Slice 65 9b: `taken` is filled as a side effect of `taskFor`; build the step-to-task map once or pin it with a test.
- [x] 3. Slice 65 6b: test that stored `step_runs` times change only when `seq` rises (no test pins it).
- [ ] 4. Slice 65 8a: run `npm test` and `npm run test:e2e` under load a few times; name the cause of the one vitest case and two `active.spec` cases that failed once.
- [x] 5. Slice 60: client text (`src/mcp/schemas.ts`, `tools.ts`, `stepTypes.ts`) says "left out keeps the stored ones, null clears"; add "an empty object keeps them" for `counts`. Also its check-2 #1 (single matcher pairing with an uncosted task: decide and pin with a test), #4 (case-only rename keeps the old spelling) and #5 (partial index `WHERE archived_at IS NULL AND steps IS NOT NULL`; migrations end at 0015 and none exists).
- [x] 6. Slice 69: `markApplied` (`src/application/fixes.ts`) checks Done before archived; a reopened finding gets a second "Applied by" line; `impactOf` marks only `sinceHours < EARLY_READ_HOURS`, not a tiny `beforeHours` (`impact.ts`); `reportFix` validates `merged_at` before `fixByKey`, so a skewed retry is refused.
- [x] 7. Slice 70: fan-out spread units (`plugin/scripts/optimiser/detectors.mjs` ~128-131) use each later run's actual seconds while the headline uses the median; build both from one value.
- [ ] 8. Slice 29: `RESUME_SLACK_MS` 3 s resume window, `currentAgents` deleting stop files inside a read helper (`session-done.mjs:105-109`), `writeJson` temp file left on kill, held goal with no SubagentStop.
- [x] 9. Slice 44: board-address links built twice (`addressLinks`, `stepUrls`) and hidden by `dedupeLinks` (`web/src/SessionCards.tsx:53-87`); build once.

Each item gets a test where behaviour changes. Slice 65 6a (older step runs cut silently) and 6c (stealIfStale race) stay out: 6a needs the owner's page design, 6c needs a lock primitive.

#### Not yet verified

- Item 4 (run `npm test` and `npm run test:e2e` under load): not run here; no cause is named.
- Item 8: not built. Its parts are in `hook-input.mjs` (`writeJson` temp file) and the resume window / SubagentStop hold in files outside **Touches**; the `currentAgents` side effect is the one part inside it and was left as is.
- Item 6, first clause (`markApplied` checks Done before archived): not built; `find` does not return `archived_at`, so the fix needs `ports.ts` / `d1Repository.ts`, outside **Touches**.
- Item 5 #1 and #4 were decided and pinned with tests (the single matcher outcome stays; a case-only rename keeps the old spelling).
- Items 1 and 2 are pinned with the repeated-label tests (`step-cost.test.mjs`) instead of a shared assignment.
