# Slice 82 — Account for the 8 skipped e2e tests

*Built 2026-12-03, merged as PR #288 (353a719). Docs only; no test changed.*

**Product:** Board (tests)

**Touches:** `e2e/` (read first), `docs/plan/unverified.md` only if a skip hides an unverified behaviour.

**Found:** feedback loop of night 2026-12-03-2033 (digest entry 209): the Slice 80 wave's `npm run test:e2e` showed
"8 skipped" and the wave wrote "I did not check why they skip". Only Slice 73's file records the count.

**Work:**
- [ ] List the 8 skipped tests (`npx playwright test --list` plus `grep -rn "test.skip\|test.fixme" e2e/`) and each one's reason.
- [ ] A skip with no stated reason, or one whose reason no longer holds, is either made to run or deleted with a one-line reason in this file.
- [ ] Each skip that stays carries a comment naming why (platform, a slice, a known bug).

**Verify:** `npm run test:e2e` summary: every remaining skip has a comment, and the count in this file matches the run.

**Accounted (2026-12-03):** `npm run test:e2e` = 428 passed, 8 skipped. All 8 are project-conditional skips (a layout that only
exists on the other project), each with its reason in the `test.skip` call, and each reason still holds:
`consumption.spec.ts:223` (phone only) and `:231` (desktop only), `projects.spec.ts:69` and `:93` (desktop: the phone's
questions sit above the projects), `usage.spec.ts:371` (desktop: the phone carries the default base only), `:398`, `:408`,
`:421` (phone only: the kinds card is the phone layout). Each runs on the project it applies to, so none hides an unverified
behaviour; no test changed and `unverified.md` needs no line.
