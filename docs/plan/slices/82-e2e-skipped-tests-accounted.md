# Slice 82 — Account for the 8 skipped e2e tests

*In progress (wave 2026-12-03), draft PR.*

**Product:** Board (tests)

**Touches:** `e2e/` (read first), `docs/plan/unverified.md` only if a skip hides an unverified behaviour.

**Found:** feedback loop of night 2026-12-03-2033 (digest entry 209): the Slice 80 wave's `npm run test:e2e` showed
"8 skipped" and the wave wrote "I did not check why they skip". Only Slice 73's file records the count.

**Work:**
- [ ] List the 8 skipped tests (`npx playwright test --list` plus `grep -rn "test.skip\|test.fixme" e2e/`) and each one's reason.
- [ ] A skip with no stated reason, or one whose reason no longer holds, is either made to run or deleted with a one-line reason in this file.
- [ ] Each skip that stays carries a comment naming why (platform, a slice, a known bug).

**Verify:** `npm run test:e2e` summary: every remaining skip has a comment, and the count in this file matches the run.
