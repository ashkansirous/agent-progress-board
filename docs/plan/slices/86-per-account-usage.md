### Slice 86 — usage and capacity per Claude account, with a combined view

*In progress (wave 2026-12-06), draft PR.*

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

- [ ] 1. **Smallest end-to-end:** add `account` end to end for cap readings.
  - Migration `0018` adds `account TEXT NOT NULL DEFAULT 'default'` to `cap_readings` and `usage_samples`, and rebuilds the cap unique index as `(account, taken_at, plan, window_kind)`.
  - `report_cap` takes an optional `account`.
  - `cap-reading.mjs` sends it.
  - `evaluateReadings` groups by account.
  - Proof: two accounts' readings in the same window both survive (domain test plus D1 repository test).
- [ ] 2. `report_usage` takes `account`, and `usage-tick.mjs` and `usage-report.mjs` send it. Add the `account` plugin option to `plugin.json`, with the folder-name fallback described above. Plugin tests cover the option, the `CLAUDE_CONFIG_DIR=.claude-b` fallback and the default.
- [ ] 3. **Read side:**
  - `usage.ts` and `consumption.ts` take an optional `account` filter. With no filter, they return one series per account plus the combined block.
  - Replace the "newest plan wins" choice (`usage.ts:285`) with newest plan per account.
  - DTOs carry `account`.
- [ ] 4. **Web page:** the usage view gets an account switcher (All / each account). "All" shows the combined tokens, each account's window bars side by side and the combined room-left line.
- [ ] 5. `src/mcp/instructions.ts` documents the `account` field on both tools.

## Verification

- `npm test` (domain, application, repository, plugin script tests).
- Live run once a second config folder exists: a session started with `CLAUDE_CONFIG_DIR` pointing at it reports.
  - `query` or the usage page shows readings for account `b` and `default` separately.
  - "All" shows both, and the combined room-left value equals the sum of the two.
