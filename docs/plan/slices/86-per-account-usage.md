### Slice 86 — usage and capacity per Claude account, with a combined view

*Done: merged as PR #304 (eee0b86), 2026-12-06. Not yet verified on the live board.*

**Migrations:** 0018

**Touches:** `migrations/0018_usage_account.sql` (new), `src/mcp/schemas.ts`, `src/mcp/instructions.ts`, `src/mcp/tools.ts`, `plugin/skills/agent-board/SKILL.md`, `src/application/ports.ts`, `src/domain/capCost.ts`, `docs/clients.md`, `test/cap.test.ts`, `test/usage.test.ts`, `test/usageTools.test.ts`, `test/usageWeb.test.ts`, `test/pluginRules.test.ts`, `e2e/usage.spec.ts`, `e2e/usageFixture.ts`, `src/domain/cap.ts`, `src/domain/usage.ts`, `src/application/usage.ts`, `src/application/consumption.ts`, `src/api/usageDto.ts`, `src/api/consumptionDto.ts`, `src/infrastructure/d1Repository.ts`, `plugin/scripts/usage-tick.mjs`, `plugin/scripts/cap-reading.mjs`, `plugin/scripts/usage-report.mjs` (+ their tests), `plugin/.claude-plugin/plugin.json`, `web/src/**`, `docs/plan/slices/86-per-account-usage.md`

Premise check 2026-12-06 (decided by the wave coordinator): the per-window grouping is in `evaluateAll` (`src/domain/cap.ts`, key `[plan, windowKind]`), so `account` joins that key; `evaluateReadings` itself is unchanged. SQLite cannot alter an index, so 0018 drops and recreates the cap identity index, and both `INSERT OR IGNORE` statements carry the new column. `account` is optional in both tool schemas and defaults to `default`, so old plugin clients keep working. The plugin option reaches the scripts as `CLAUDE_PLUGIN_OPTION_ACCOUNT`.

## Why

Owner (2026-12-06), while setting up a second Claude account: "the agent-board should have a way to combine the consumption and capacity, probably by logging their data, limit, usage, etc separately and then combining them when the report requires it. does the plugin it has support this case?"

It does not. Grounded on origin/main, 2026-12-06:
- `report_usage` and `report_cap` (`src/mcp/schemas.ts:157-187`) and their tables (`migrations/0003_usage.sql`, `0015_usage_label.sql`) have no account field.
- The cap unique index is `(taken_at, plan, window_kind)` (`0003_usage.sql:39`).
- `src/application/usage.ts:285` shows only the newest plan, and `:311` drops token samples from other plans.
- `src/domain/cap.ts` `evaluateReadings` groups by plan and window only. It drops a lower reading in the same window as stale.

So two accounts on the same plan would interleave in one window. The lower account's readings would be dropped or read as resets. With two different plans, one of the accounts would vanish.

The plugin already knows the folder it reads (`usage-tick.mjs:88-103`: `AGENT_BOARD_CLAUDE_DIR`, else `CLAUDE_CONFIG_DIR`, else `~/.claude`). It just never sends it.

## Decisions (decided by this planning session, following the owner's ask)

- **Account label:**
  - It is a new plugin option, `account`.
  - When the option is empty, the label is the config folder's name (`.claude` gives `default`, `.claude-b` gives `b`).
  - No email or account id is sent. The label is short free text, like `environment`.
- **Store separately, combine at read time:**
  - Every usage sample and cap reading carries `account`.
  - Existing rows get `default`.
  - Cap evaluation runs per (account, plan, window).
- **Combined view:**
  - Tokens sum across accounts.
  - Capacity is shown per account, plus a combined "room left" line: the sum over accounts of (100% − used%), with each account's plan and reset time beside it. It is never one blended percentage, because 1% of one plan is not 1% of another.

## Work

- [x] 1. **Smallest end-to-end:** add `account` end to end for cap readings.
  - Migration `0018` adds `account TEXT NOT NULL DEFAULT 'default'` to `cap_readings` and `usage_samples`, and rebuilds the cap unique index as `(account, taken_at, plan, window_kind)`.
  - `report_cap` takes an optional `account`.
  - `cap-reading.mjs` sends it.
  - `evaluateReadings` groups by account.
  - Proof: two accounts' readings in the same window both survive (domain test plus D1 repository test).
- [x] 2. `report_usage` takes `account`, and `usage-tick.mjs` and `usage-report.mjs` send it. Add the `account` plugin option to `plugin.json`, with the folder-name fallback described above. Plugin tests cover the option, the `CLAUDE_CONFIG_DIR=.claude-b` fallback and the default.
- [x] 3. **Read side:**
  - `usage.ts` and `consumption.ts` take an optional `account` filter. With no filter, they return one series per account plus the combined block.
  - Replace the "newest plan wins" choice (`usage.ts:285`) with newest plan per account.
  - DTOs carry `account`.
- [x] 4. **Web page:** the usage view gets an account switcher (All / each account). "All" shows the combined tokens, each account's window bars side by side and the combined room-left line.
- [x] 5. `src/mcp/instructions.ts` documents the `account` field on both tools.

## Verification

- `npm test` (domain, application, repository, plugin script tests).
- Live run once a second config folder exists: a session started with `CLAUDE_CONFIG_DIR` pointing at it reports.
  - `query` or the usage page shows readings for account `b` and `default` separately.
  - "All" shows both, and the combined room-left value equals the sum of the two.

*Changed while building:*
- Migration 0018 also drops and recreates the usage sample identity index with `account` in front (the plan only named the cap index), so a second account's sample of the same agent, model, environment and moment is not dropped by `INSERT OR IGNORE`. Both `DROP INDEX` statements use `IF EXISTS`.
- The usage response gains `account_caps` (one cap line per account), `room_left` (per window kind, the sum of 100 minus used percent over accounts, with each account's plan and reset beside it; an account whose window reset has passed counts as full and is marked `projected`) and `cap_scope`. With several accounts and no account chosen, `cap_scope` is `pick_account`: the top-level cap, cap cost and plan are empty on purpose and the web page shows each account's bars side by side with a note to pick one account for the cost estimate.
- The Consumption page has an account picker and defaults to the newest-reporting account when several report, since its cost estimate needs one account's plan and cap.
- The plugin `account` option falls back to the config folder's name (`.claude` is `default`, `.claude-b` is `b`).

*From review:*
review read: `reviews/s86-per-account-usage-high.md` findings 8/8 "the account list loses accounts once one is chosen"
review read: `reviews/s86-per-account-usage-medium.md` findings 2/2 "choosing an account shrinks the plan list"
review read: `reviews/s86-per-account-usage-check.md` findings 5/5 "Consumption goes blank with 2+ accounts and no account chosen."
review read: `reviews/s86-per-account-usage-check2.md` findings 4/4 "usage_samples unique identity lacks account; second account's sample dropped."
review read: `reviews/s86-per-account-usage-check3.md` findings 5/5 nits, none numbered "account names are case-sensitive"
- High findings 1, 2, 5, 6 and 8: fixed (outcome list of the file).
- Skipped #7 (`reviews/s86-per-account-usage-high.md`): "the usage sample identity index ignores account" - speculative in pass 1; the same index was then fixed as check2 #1 (`reviews/s86-per-account-usage-check2.md`), so it is fixed in the end.
- Skipped #3 (`reviews/s86-per-account-usage-high.md`): "the folder-name fallback relabels existing single-account installs" - the slice Decision "Account label" sets the config-folder-name fallback.
- Skipped #4 (`reviews/s86-per-account-usage-high.md`): "the All view hides the cap line, cap cost and phone cap card" - the slice Decision "Combined view" says never one blended percentage, so All shows per-account tiles, not one cap line and cost.
- Skipped #1 (`reviews/s86-per-account-usage-medium.md`): "an unknown `account` returns a normal-looking empty-cap response" - an unknown account is the same as an account with no data yet, so an empty cap is the right answer.
- Medium finding 2: fixed.
- Check pass 1 findings 1 to 5 and check pass 2 findings 1 to 4: fixed (outcome lists of both files).
- Check pass 3: no findings reopened the code; its five nits (reset estimate when a short window has no reported reset, a comment in `bySeriesThenTime`, an account with no reading for a window kind left out of room left without a marker, migration deploy order, case-sensitive account names) were not changed.

*Suite (`reviews/s86-per-account-usage-suite.md`):* lint, typecheck, `npm test` (1285 vitest), plugin tests (725) and e2e (432 passed, 8 skipped) exit 0; D1 migrations 0001 to 0018 apply on a fresh local D1.

#### For CLAUDE.md (lifted 2026-12-06)

- The plugin takes an `account` option (a short label, never an email or id); empty, it is the config folder's name (`.claude` is `default`, `.claude-b` is `b`). Every usage sample and cap reading carries `account`, cap windows are evaluated per (account, plan, window kind), and both unique identities (`cap_readings`, `usage_samples`) lead with `account`; the combined view is a sum of room left per account, never a blended percentage (Slice 86: docs/plan/slices/86-per-account-usage.md).

#### For README.md (lifted 2026-12-06)

- The plugin `account` option names the Claude account that reports; two accounts then show side by side on the usage page (Slice 86: docs/plan/slices/86-per-account-usage.md).

#### Not yet verified

- [owner] The live board after deploy shows two accounts side by side once account B reports (after the owner runs `claude-b`).
- [session] Migration 0018 on the remote D1: the pipeline applies it before deploy (`deploy:ci`); run-wave reads the Workers Build result after merge.
