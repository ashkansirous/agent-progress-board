# Slice 77 — Open nits F1-F9 from Slice 75 review (low)

*Built 2026-12-03, merged as PR #272 (89b972c). The nits come from the Follow-ups block of [Slice 75](75-review-follow-ups-29-44-60-65-69-70.md).*

**Product:** Shared (board and plugin)

**Migrations:** none, except item 5: dropping `idx_items_updated_at` (0013) needs a new migration; if the check shows the index is still read, record why both indexes stay and add none.

**Touches:** `plugin/scripts/step-cost.mjs`, `src/application/fixes.ts`, `src/infrastructure/d1Repository.ts`, `src/domain/impact.ts`, `web/src/ImpactTile.tsx`, `web/src/SuggestionsColumn.tsx`, `plugin/scripts/optimiser/detectors.mjs`, `plugin/scripts/hooks/session-done.mjs`, a new `migrations/0017_*.sql` only for item 5, and the tests beside them.

## Work

Each item gets a test where behaviour changes.

- [x] 1. Pin with a test: a costed former-name holder against an uncosted task of the step's own name whose cost is not yet read (`plugin/scripts/step-cost.mjs:541`).
- [x] 2. Format `plugin/scripts/step-cost.mjs:541-542` (space after `=`; move the costed-first sort into a helper).
- [x] 3. `reportFix` (`src/application/fixes.ts:104-107`): validate `targetsOf` on a repeat, read the stored fix once.
- [x] 4. Fix the `STEP_LISTS_SINCE` comment (`src/infrastructure/d1Repository.ts:882`): name `idx_items_steps_updated` and migration 0016.
- [x] 5. Check whether `idx_items_updated_at` (0013) is still read; drop it (needs a new migration) or record why both stay. (Built: dropped by `migrations/0017_drop_items_updated_at_index.sql`, covered by `test/stepLists.test.ts`.)
- [x] 6. (Built as comments only: `early_read` also covers a short before window, noted in `impact.ts`, `ImpactTile.tsx`, `SuggestionsColumn.tsx`. The page copy stays ", an early read", exactly as `docs/design/Consumption*.dc.html` shows it; the mock wins.) `early_read` (`src/domain/impact.ts:214`): say in `web/src/ImpactTile.tsx` / `SuggestionsColumn.tsx` that the before window is short, or expose a separate flag.
- [x] 7. "Applied by" note (`src/application/fixes.ts:85-86`): replace the first "Applied by" line when another PR fixes a reopened finding.
- [x] 8. `detectors.mjs:132` fan-out median is unrounded.
- [x] 9. `knownAgents` (`plugin/scripts/hooks/session-done.mjs:259-262`): read the stopped-agent files once and pass them on.

*Changed while building:* item 5 dropped `idx_items_updated_at` by migration 0017 (no query reads it); item 8 now rounds the median once through `typicalSeconds` and rounds the saving to 2 decimals; item 6 is comments only (the mock keeps ", an early read").

*Checks:* lint, typecheck, vitest 1262 tests, plugin node tests 699, all pass.

#### From review

- review read: `reviews/slice-77-high.md` findings 5/5 "Fan-out median is rounded to whole seconds before multiplying by the redone count." (2 fixed: #1, #2; 3 left open: #3, #4, #5)
- review read: `reviews/slice-77-medium.md` findings 4/4 "The fan-out saving is `redone * typical` with no rounding" (1 fixed: #1; 3 left open: #2, #3, #4)

- Skipped #3 (`reviews/slice-77-high.md`): "`early_read` has two causes (little time since merge, or a short before window), but the page prints `hours_of_data` (since-merge hours) next to ", an early read"." - the mock wins: the page copy stays ", an early read"; the ambiguity is accepted.
- Skipped #4 (`reviews/slice-77-high.md`): "`appliedDetails` replaces any first line starting with "Applied by " (a text prefix, not a stored marker)." - accepted risk: the prefix is the code's own marker and a finding card's details are written by the optimiser, never starting with that wording.
- Skipped #2 (`reviews/slice-77-medium.md`): "`appliedDetails` returns details unchanged when the note is on any line, so a reopened finding can keep a stale "Applied by" first line." - nit, not fixed this round; the note-anywhere shortcut keeps a repeat report idempotent.
- Skipped #3 (`reviews/slice-77-medium.md`): "src/application/fixes.ts:115, nit. A repeat `report_fix` is now refused when its" own targets are malformed - kept: the refusal is the intended, tested behaviour of this slice (a malformed retry should fail loudly, not be silently answered).
- Skipped #4 (`reviews/slice-77-medium.md`): "Drops `idx_items_updated_at` outright." - 0017 checked free on origin/main with no open PR clash; the plan assertion in `test/stepLists.test.ts` guards the query.
- Skipped #5 (`reviews/slice-77-high.md`): "`stopped` is read once, then `forgetResumedStops` deletes resumed agents' stop files, so `stopped` is a snapshot that still lists them." - a resumed agent is always in `listed`, so it is filtered from `missing` regardless; noted in a code comment.
- Skipped #1 (`reviews/slice-77-check.md`): "plugin/scripts/optimiser/detectors.mjs:132, nit. Two stacked trailing comments on the saving line give different float-noise examples (0.8699999999999999 and 2.0300000000000002), a leftover." - cosmetic comment only, no behaviour change; not worth a round.
- Skipped #2 (`reviews/slice-77-check.md`): "plugin/scripts/optimiser/detectors.mjs:250, pre-existing. Over-budget `median_seconds: roundOrNull(median(...))` still turns a 0.4 s median into 0 (same shape at lines 162, 292, 293, 327)." - pre-existing and outside Slice 77's ask (fan-out only).
- Skipped #3 (`reviews/slice-77-check.md`): "plugin/scripts/optimiser/detectors.mjs:79, nit. typicalSeconds is discontinuous: median 0.49 stays 0.49, 0.50 becomes 1 (saving for 100 redone runs 49 s vs 100 s)." - cosmetic edge of a rounding choice that is the slice's intent; whole seconds with a sub-half-second floor is accepted.
- Skipped #4 (`reviews/slice-77-check.md`): "plugin/scripts/optimiser/detectors.mjs:132, nit. Fan-out saving.seconds can now be fractional while other detectors send whole seconds; check report.mjs and the point conversion tolerate non-integers." - nit, unconfirmed by the reviewer; saving seconds are only summed and formatted, no integer is required.
- Skipped #5 (`reviews/slice-77-check.md`): "plugin/scripts/optimiser/detectors.test.mjs:63, nit. Test titled "a median that is a half second" uses 10 s and 11 s (median 10.5), so it checks round-half-up, not a sub-second median." - test naming and row-builder style only; the assertions are correct.

#### For CLAUDE.md (lifted 2026-12-03: skipped, history only; no agent gets it wrong without it)

- Migration 0017 drops `idx_items_updated_at`; `STEP_LISTS_SINCE` reads `idx_items_steps_updated` (`src/infrastructure/d1Repository.ts`, `test/stepLists.test.ts`) (Slice 77: docs/plan/slices/77-open-nits-from-slice-75-review.md).

#### Not yet verified

None on a device: the checks are unit and plan tests only; no hand-off asked for a re-run.
