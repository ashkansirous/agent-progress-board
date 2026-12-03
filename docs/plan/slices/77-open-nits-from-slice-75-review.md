# Slice 77 — Open nits F1-F9 from Slice 75 review (low)

*In progress (wave 2026-12-03), draft PR. The nits come from the Follow-ups block of [Slice 75](75-review-follow-ups-29-44-60-65-69-70.md).*

**Product:** Shared (board and plugin)

**Migrations:** none, except item 5: dropping `idx_items_updated_at` (0013) needs a new migration; if the check shows the index is still read, record why both indexes stay and add none.

**Touches:** `plugin/scripts/step-cost.mjs`, `src/application/fixes.ts`, `src/infrastructure/d1Repository.ts`, `src/domain/impact.ts`, `web/src/ImpactTile.tsx`, `web/src/SuggestionsColumn.tsx`, `plugin/scripts/optimiser/detectors.mjs`, `plugin/scripts/hooks/session-done.mjs`, a new `migrations/0017_*.sql` only for item 5, and the tests beside them.

## Work

Each item gets a test where behaviour changes.

- [ ] 1. Pin with a test: a costed former-name holder against an uncosted task of the step's own name whose cost is not yet read (`plugin/scripts/step-cost.mjs:541`).
- [ ] 2. Format `plugin/scripts/step-cost.mjs:541-542` (space after `=`; move the costed-first sort into a helper).
- [ ] 3. `reportFix` (`src/application/fixes.ts:104-107`): validate `targetsOf` on a repeat, read the stored fix once.
- [ ] 4. Fix the `STEP_LISTS_SINCE` comment (`src/infrastructure/d1Repository.ts:882`): name `idx_items_steps_updated` and migration 0016.
- [ ] 5. Check whether `idx_items_updated_at` (0013) is still read; drop it (needs a new migration) or record why both stay.
- [ ] 6. `early_read` (`src/domain/impact.ts:214`): say in `web/src/ImpactTile.tsx` / `SuggestionsColumn.tsx` that the before window is short, or expose a separate flag.
- [ ] 7. "Applied by" note (`src/application/fixes.ts:85-86`): replace the first "Applied by" line when another PR fixes a reopened finding.
- [ ] 8. `detectors.mjs:132` fan-out median is unrounded.
- [ ] 9. `knownAgents` (`plugin/scripts/hooks/session-done.mjs:259-262`): read the stopped-agent files once and pass them on.
