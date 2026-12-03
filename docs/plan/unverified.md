# Not yet verified

Every open "Not yet verified" check, one block per slice. A check that passes, or that the
owner confirms, is removed here and its slice marked `verified`.

### Slice 75: Review follow-ups still open in Slices 29, 44, 60, 65, 69, 70 ([slice](slices/75-review-follow-ups-29-44-60-65-69-70.md))

- [session] Item 4: run `npm test` and `npm run test:e2e` under load, a few times; not run here, and no cause is named for the one vitest case and two `active.spec` cases that failed once.

### Slice 76: Steady plugin tests and sync-docs reads under load ([slice](slices/76-steady-plugin-tests-and-sync-docs-reads.md))

- [session] The cause of items 2 and 3 was not reproduced under load, and the "20 passes in a row beside a second full `npm test`" check has not been run (only 3 reruns each of the three touched test files, alone).

### Slice 74: Consumption threads say what they were: task, role and helpers ([slice](slices/74-threads-say-what-they-were.md))

- [chrome] After the release, `/api/consumption?range=window` lists no thread named `<project>/session-...`, and each thread has a role (check run by the live-checks run).
- [session] A session started with `AGENT_BOARD_ROLE` shows that role on the page.

### Slice 73: Slice 59 check-pass follow-ups ([slice](slices/73-slice-59-check-pass-follow-ups.md))

- [owner] **You:** Check chat threads on the Consumption page | Open `<board address>` after the batched release; on the Consumption tab confirm thread names are the session cards' titles, the remainder thread's points spread over the windows, and the newest bucket shows no spike.

### Slice 72: The optimiser's suggestions on the Consumption page, with their effect on the week ([slice](slices/72-suggestions-in-the-page.md))

- [chrome] The live Consumption page lists the newest weekly report's suggestions, a tick moves the forecast's third line, and Details opens and closes.
- [chrome] An applied row shows "Applied ...", "Predicted ..." and "Measured since ..." once a `Fix for:` merge is recorded.

### Slice 62: A running step reports its cost, so tokens and context breaches show live ([slice](slices/62-running-step-cost.md))

- [session] A real Claude Code session with the updated plugin shows a running step's tokens and peak context on its card and a context breach line while the step runs.

### Slice 71: This week's cap and where it is heading ([slice](slices/71-week-forecast.md))

- [chrome] On the owner's board the forecast shows once the window is 12 hours old. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [chrome] On the live board the forecast card shows once the week's window is 12 hours old, and the at-cap card after a cap. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)

### Slice 65: Task-row and step-cost review follow-ups ([slice](slices/65-step-and-cost-follow-ups.md))

- [session] Item 8a: run the full suite (`npm test`, `npm run test:e2e`) under load a few times; the one vitest case and the two `active.spec` cases that failed once did not repeat in isolation and no cause is named.
- [session] Item 5 and the `projectSlug` change in a real Claude Code session: a hook report files under the real project, and a forced git timeout skips the report instead of filing under the folder name. (live check 2026-12-02: release not live: the installed plugin is e382fe9 (updated 03:55Z tonight), which predates this slice's plugin change)
- [session] Item 4: a real plugin copy's Stop hook sends `seq` on every cost, so no step loses its cost to the refusal. (live check 2026-12-02: release not live: the installed plugin is e382fe9 (updated 03:55Z tonight), which predates this slice's plugin change)
- [owner] 6a: whether a step whose run is older than an item's newest 1000 should show a mark; needs a reply field and page design.

### Slice 64: A permission-prompt card names the tool and command ([slice](slices/64-permission-card-names-tool.md))

- [session] A real permission prompt's card names the tool and command after the plugin update reaches the installed copy; record one real payload then (the same check sits in the Slice 27 block of this file). (live check 2026-12-02: release not live: the installed plugin is e382fe9 (updated 03:55Z tonight), which predates this slice's plugin change)

### Slice 69: A shipped fix shows on the chart with its measured impact ([slice](slices/69-fix-marker-and-impact.md))

- [session] After the first real `Fix for:` merge, the board's `fixes` row holds GitHub's `mergedAt` (read back). (live check 2026-12-02: unreachable: no `Fix for:` merge since the release (first deploy of Slice 69 at 08:10Z tonight))
- [chrome] The Consumption page shows the fix marker and the impact tile on the live board after the release. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [owner] The owner's shipping step calls `report-fix.mjs` after a merge (planned in the owner's config repo).

### Slice 70: The optimiser estimates tokens saved per week and sends structured suggestions ([slice](slices/70-optimiser-savings-in-tokens.md))

- [owner] The owner's optimiser config gets `bigModel.cheaperModel` set to the smaller model's exact name; until then big-model points show a dash.
- [session] The next weekly dry-run report card holds a `suggestions-json` block (read back with `get_item`) after the plugin update. (live check 2026-12-02: release not live: the installed plugin is e382fe9 (updated 03:55Z tonight), which predates this slice's plugin change)

### Slice 60: Process-key review follow-ups (from Slice 55) ([slice](slices/60-process-key-follow-ups.md))

- [session] A real TaskUpdate rename in a Claude Code session renames the card's step with no duplicate row, after the plugin update. (live check 2026-12-02: release not live: the installed plugin is e382fe9 (updated 03:55Z tonight), which predates this slice's plugin change)

### Slice 68: Consumption page: what each thread used, by range ([slice](slices/68-consumption-by-thread.md))

- [chrome] The Consumption page on the live board after the batched release: tab order, the three ranges, both measures, the tooltip, and `/api/consumption?range=window` listing the real threads by name. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [session] After the batch release deploys, write the new palette keys into the live `BOARD_CONFIG` secret (not written: the deployed code drops the whole `palettes` block on unknown keys), then read the palette back from `/api/consumption`. (live check 2026-12-02: unreachable: no Cloudflare API token on this machine (secrets store has none), so the live secret cannot be written or read)
- [chrome] Chat placement per session (a chat is one thread per environment today; Slice 73 item 6). (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)

### Slice 59: Step and sync rule follow-ups from Slice 51's reviews ([slice](slices/59-step-and-sync-rule-follow-ups.md))

- [session] A real hook report keeps renamed steps' times. (live check 2026-12-02: release not live: the installed plugin is e382fe9 (updated 03:55Z tonight), which predates this slice's plugin change)
- [chrome] A checks-only slice tile shows its bar and "N checks to do" on the live board after release. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [session] A real first sync of a repo: the created count equals the repo's plan rows new to the board (item 9; cause found in code, `rows=<expanded count>` added to the sync line, tested against a fake board). (live check 2026-12-02: unreachable: no first sync of a new repo happened in this run)

### Slice 66: An empty status table must not close doc-synced items ([slice](slices/66-empty-table-keeps-synced-items.md))

- [session] The next real doc sync of a repo whose table is empty prints the skip line and closes nothing. (live check 2026-12-02: unreachable: no repo with an empty status table synced in this run)

### Slice 61: Optimiser detector and discovery follow-ups ([slice](slices/61-optimiser-follow-ups.md))

- [session] A real `--file-findings` run closes an unlisted project's gone cards only after that project's full per-project read. (live check 2026-12-02: unreachable: a `--file-findings` run files finding cards and is the owner's choice, not run unattended)

### Slice 67: The cap-cost table shows only believable numbers ([slice](slices/67-believable-cap-cost.md))

- [chrome] After item 7's deploy, the live usage page shows Haiku cheaper than Opus, or a dash where the data is too thin. (2026-11-27, items 1 to 6 live with `fitFrom` 2026-11-19 set in `BOARD_CONFIG`: a replay of the live data through the deployed code gave Opus 302.7M tokens per 1%, Sonnet 56.7M, Haiku 18.6M, so Haiku at 16.3x Opus; Fable no row, its only data predates `fitFrom`.) (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [chrome] The own-cap rule (Decisions 3) matches the live `weekly:<model>` cap readings; read the readings and the page after the deploy and write the result into Decisions 3. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)

### Slice 57: Process optimiser: a skill that finds waste in the recorded runs ([slice](slices/57-process-optimiser.md))

- [session] Live: the first weekly dry-run report exists on the board with at least one real run per detector input (needs the release, the plugin update and the owner's optimiser config). (live check 2026-12-02: unreachable: no optimiser report card on the board yet (the owner's optimiser config line in this file is still open))
- [owner] Read four weeks of dry-run reports at `<board address>/`, then ask for a slice that turns finding cards on (`--file-findings` as the default).

### Slice 56: Budgets per process, with a live breach on the card ([slice](slices/56-process-budgets.md))

- [chrome] Live: a step with a 1-minute test budget, left running 2 minutes, shows the over-budget line on the board (needs the release and a budgets entry in the private config). (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [owner] Add real per-process budgets to the board's private config (`BOARD_CONFIG`) when wanted; the default 150k peak-context budget already applies.

### Slice 54: Cost per step: model, tokens, peak context, compactions ([slice](slices/54-step-cost.md))

- [session] A real slice build's card shows the cost line on its implement-slice agent row, and `get_item` returns the same numbers. (live check 2026-12-02: failed, follow-up in Slice 54)
- [session] A real `/compact` in a live session counts one compaction on the active step. (live check 2026-12-02: unreachable: a headless run cannot send /compact)
- [chrome] The cost line wraps on a phone-width board. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)

### Slice 53: Task tools become card steps with times seen by the hooks ([slice](slices/53-task-tools-steps.md))

- [session] A compaction adds to the running step's count. (live check 2026-12-02: unreachable: no compaction happened in this run)

### Slice 51: Blocked step state, true step times, and a visible reason when a card reopens ([slice](slices/51-blocked-steps-true-times.md))

- [chrome] On the live board after the release, a slice card with a blocked step shows orange, and an owner-blocked one shows red under Needs you. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [session] In a real session, the hook's reports keep the session's own step children and drop an aged-out agent row. (live check 2026-12-02: unreachable: own step children were kept, but no agent row aged out in the run to see it dropped)

### Slice 50: Item tools one by one and in batches, archive instead of delete ([slice](slices/50-batch-and-archive.md))

- [session] After release, run the plugin's sync in the owner's repo that hit the 200-item cap: it sends in several batches, no "exceed the 200-item cap" line appears, and the board's project block shows its open slices. (live check 2026-12-02: unreachable: the repo that hit the cap is not named; the config repo's sync (45 items, 1 batch) is not it)

### Slice 52: Spike, one session's true step timeline ([slice](slices/52-timeline-spike.md))

- [session] Compaction before/after context was not measured (the 87 s run had none): the cost slice forces one compaction to measure before/after context. (live check 2026-12-02: unreachable: a headless run cannot force /compact)

### Slice 48: Follow-ups left open by Slice 47 ([slice](slices/48-slice-47-follow-ups.md))

- [chrome] Items 1 and 2: on the live page, an aborted first load shows no stranded spinner, and returning to `#/needs-you` or an Active card scrolls again. Tried 2026-11-19: the aborted first load was not provoked; the scroll half passed (scrollY 0 to 672 on arrival at `#/needs-you`). (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)

### Slice 47: Open review follow-ups of Slices 33 to 36, 39 to 41 and 46 ([slice](slices/47-open-follow-ups.md))

- [chrome] Opening `#/needs-you` scrolls to the first waiting card once per arrival, and a drawer at `#/open/<key>` opens on fresh data. Tried 2026-11-19: the scroll half passed, but a drawer opened with no new board fetch, so its freshness is not proven. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)

### Slice 46: Follow-ups left open by Slice 45 ([slice](slices/46-slice-45-follow-ups.md))

- [session] After the plugin updates and a session restarts, a Stop that follows a SubagentStop leaves the session card closed (item 1). Tried 2026-11-19: needs a controlled SubagentStop and Stop run, which cannot be made without creating cards. (live check 2026-12-02: unreachable: this run reports an own task card, which hooks never close (Slice 41), so no session card closes)
- [session] A waiting card whose question holds a `-p <secret>` line shows it masked on the board (item 7). Tried 2026-11-19: no such waiting card is on the board. (live check 2026-12-02: unreachable: no waiting card with a `-p <secret>` line is on the board)

### Slice 44: English only, and an owner step reads as a short title plus its steps ([slice](slices/44-english-only-owner-steps.md))

- [chrome] After the release, the page reads English on a browser set to German. Tried 2026-11-19: the browser language cannot be set to German without changing Chrome settings. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [chrome] A `**You:** ` line in the new form shows on the board as "Slice N: <action>" with its steps underneath. Tried 2026-11-19: no card in the new form is on the board; owner steps read "YOUR STEP" plus text. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)

### Slice 43: Owner steps on the board read right ([slice](slices/43-owner-cards-read-right.md))

- [chrome] The Verification box in the slice: after the release and one doc sync on the live board, "Needs you" shows owner steps as "Your step" with working links and `AGENT_BOARD_URL` in full. Tried 2026-11-19: "YOUR STEP" cards render with text, but none holds a link or `AGENT_BOARD_URL`, so the links half is unseen. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [phone] The phone card shows the project name, not "Your step" (check pass 2 #6, follow-up). Tried 2026-11-19: phone Chrome stops at the Access sign-in. (live check 2026-12-02: unreachable: phone Chrome on the S21 still stops at the Cloudflare Access sign-in (device-test, 08:16Z))
- [chrome] The live Usage page's Environment tab shows no overlapping "Reset" across a weekly reset ([Slice 45](slices/45-night-1602-follow-ups.md) item 8). The "NaN:00" half passed in Chrome on 2026-11-19; the reset half could not be seen because no reset fell in the window (next: Tue 24 Nov). When it passes, `mark_done` the bug card `agent-progress-board/bug-usage-env-axis-nan`. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)

### Slice 41: Only a task with an outcome gets a card ([slice](slices/41-tasks-with-outcome.md))

- [session] A plain chat question makes no card. Tried 2026-11-19: an absence cannot be seen without creating a plain chat. (live check 2026-12-02: unreachable: an absence needs a plain chat in an interactive session)

### Slice 33: Doc sync never retypes live work, and checks and parts count right ([slice](slices/33-sync-and-checks-rules.md))

- [chrome] After the release, the owner's next plan sync shows the same `checks_not_tried` count as the slice files, and a stale or blocked check shows muted under its slice. Tried 2026-11-19: the board header shows 71 checks for the config repo against 73 in its unverified.md; the slice-file counts and the muted style were not compared. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)

### Slice 40: The plugin puts background agents into the step tree ([slice](slices/40-agents-in-tree.md))

- [session] On the owner's machine, two background agents show as running child rows under the step that started them, and a helper's own steps appear under its row (no device run: plugin hook behaviour needs a real Claude Code session). Tried 2026-11-19: a session card notes "background agents running", but no agent child rows were seen on the board. (live check 2026-12-02: unreachable: three agents showed as running child rows (08:14Z), but no helper reported steps of its own under its row)

### Slice 39: Steps are a tree: sub-steps unfold in place, and several can run at once ([slice](slices/39-step-tree.md))

- [phone] On a phone and the deployed board, a real tree with helpers reporting `under_step` in parallel. Tried 2026-11-19: phone Chrome stops at the Access sign-in. (live check 2026-12-02: unreachable: phone Chrome on the S21 still stops at the Cloudflare Access sign-in (device-test, 08:16Z))
- [phone] The ring under reduced motion, on a real device. Tried 2026-11-19: phone Chrome stops at the Access sign-in. (live check 2026-12-02: unreachable: phone Chrome on the S21 still stops at the Cloudflare Access sign-in (device-test, 08:16Z))

### Slice 36: Board, Active and drawer pages: review leftovers ([slice](slices/36-board-page-fixes.md))

- [phone] On a phone, the board read stops one tick after leaving a page, and the Usage tab count reads the cached board. Tried 2026-11-19: phone Chrome stops at the Access sign-in. (live check 2026-12-02: unreachable: phone Chrome on the S21 still stops at the Cloudflare Access sign-in (device-test, 08:16Z))
- [phone] On a phone, the open drawer stays open through a reload. Tried 2026-11-19: phone Chrome stops at the Access sign-in. (live check 2026-12-02: unreachable: phone Chrome on the S21 still stops at the Cloudflare Access sign-in (device-test, 08:16Z))

### Slice 35: Usage page and cost figures: review leftovers ([slice](slices/35-usage-page-fixes.md))

- [phone] On a phone or desktop in a zone with daylight saving, the Usage page's bars, reset markers and labels line up across a clock change (next change: late March). (live check 2026-12-02: unreachable: phone Chrome on the S21 still stops at the Cloudflare Access sign-in (device-test, 08:16Z))

### Slice 42: A built slice whose checks are untried shows as built, not in progress ([slice](slices/42-built-not-in-progress.md))

- [phone] A device look at the Built section on a phone. Tried 2026-11-19: phone Chrome stops at the Access sign-in. (live check 2026-12-02: unreachable: phone Chrome on the S21 still stops at the Cloudflare Access sign-in (device-test, 08:16Z))

### Slice 37: Access answers, ending a grant, and the setup page's leftovers ([slice](slices/37-access-and-grants.md))

- [session] Key cool-down: see the Decision above (`guardedKeys` in `src/api/access.ts`). Tried 2026-11-19: needs a forced Access key failure, which cannot be provoked read-only. (live check 2026-12-02: unreachable: needs a forced Access key failure)

### Slice 31: Plan sync and waiting cards read the documents and transcripts right ([slice](slices/31-sync-and-waiting-text.md))

- [session] A real Notification hook run on the owner's machine opens a waiting card with masked text. Tried 2026-11-19: no Notification-hook waiting card with masked text was on the board. (live check 2026-12-02: unreachable: no Notification hook fires in a non-interactive run)
- [session] A real plan sync from a repo with parked slices. Tried 2026-11-19: no sync from a repo with parked slices ran during the pass. (live check 2026-12-02: unreachable: no plan sync from a repo with parked slices ran)

### Slice 30: The plugin's usage and cap scripts: review leftovers ([slice](slices/30-usage-script-fixes.md))

- [session] A real session on the owner's machine sends cap readings after a plan switch with the address unusable. Tried 2026-11-19: no plan switch with an unusable address was seen. (live check 2026-12-02: unreachable: no plan switch with an unusable address)
- [cloud] The `docs/setup/cloud.md` setup loop on a real cloud box. (live check 2026-12-02: unreachable: no cloud session could be started from this unattended run; an Agent launch with remote isolation ran in a local worktree instead)

### Slice 29: Session cards keep background agents' state right ([slice](slices/29-agent-state-fixes.md))

- [session] On the owner's machine: one session with two parallel background agents. Both agents' steps show, the card closes after the last stops, and the title stays. Tried 2026-11-19: needs two parallel background agents in a controlled session; none was seen. (live check 2026-12-02: unreachable: both agents' rows showed, but this run's own task card is never closed by hooks (Slice 41), so the close half cannot be seen)

### Slice 28: Cloud and VM sessions report their usage under their own label ([slice](slices/28-cloud-usage.md))

- [cloud] A real cloud session's usage shows on the usage page under its own label. (live check 2026-12-02: unreachable: no cloud session could be started from this unattended run; an Agent launch with remote isolation ran in a local worktree instead)
- [cloud] The cloud records path `/root/.claude` is untried in a real cloud session. (live check 2026-12-02: unreachable: no cloud session could be started from this unattended run; an Agent launch with remote isolation ran in a local worktree instead)
- [cloud] The setup-time variables (unset during the setup script) are untried. (live check 2026-12-02: unreachable: no cloud session could be started from this unattended run; an Agent launch with remote isolation ran in a local worktree instead)
- [cloud] The Stop hook's detached send (`usage-tick` spawns a background run) is untried in a cloud VM. (live check 2026-12-02: unreachable: no cloud session could be started from this unattended run; an Agent launch with remote isolation ran in a local worktree instead)

### Slice 26: The "all kinds" cost figure stays steady across a weekly reset ([slice](slices/26-mix-after-reset.md))

- [session] Live before/after figure across a weekly reset (work item 1): needs a data export replayed through `readUsage`. Tried 2026-11-19: needs a data export replayed through `readUsage` offline. (live check 2026-12-02: unreachable: needs a data export replayed through readUsage offline)
- [chrome] The page on the live board after the first weekly reset since this merged. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)

### Slice 27: Every "Needs you" card says what is needed, for which work, and why ([slice](slices/27-needs-you-cards.md))

- [session] In a real Claude Code session with the plugin: an idle prompt after a status line opens no card; one after a question opens a card with that question; a permission prompt card names the tool and command. Tried 2026-11-19: no idle-prompt or permission-prompt card was on the board. (live check 2026-12-02: unreachable: no idle or permission prompt in a non-interactive run (follow-up in Slice 27))

### Slice 22: Token usage and cap readings from the plugin ([slice](slices/22-plugin-usage.md))

- [session] With `report_usage` off no usage call goes out and the card stays live. Tried 2026-11-19: needs `report_usage` turned off, a settings change. (live check 2026-12-02: unreachable: needs report_usage turned off, a settings change)
- [session] That `CLAUDE_CONFIG_DIR` reaches the plugin's hooks (the fixer did not check Claude Code's docs). Tried 2026-11-19: not checked. (live check 2026-12-02: unreachable: needs a session started with CLAUDE_CONFIG_DIR set)

### Slice 24: Set up your own board: a guide Claude follows ([slice](slices/24-own-board-guide.md))

- [owner] The Access step assumes the page is on a custom hostname and agents use the `workers.dev` address (how the live board was built); Access directly on `workers.dev` was not tried.
- [owner] That a Workers Builds token on a fresh account can run the D1 migrations in `deploy:ci` and provision the `OAUTH_KV` namespace on the first deploy ("created for you" in the guide); if the token lacks D1 edit the deploy fails with an auth error.
- [owner] A fresh Claude Code following the guide in a new Cloudflare account ends with a board that shows a test card.
- [owner] The dashboard menu path in `docs/setup/own-board.md` for editing the Workers Builds token (not checked).
- [owner] The guide's Workers Builds fields (branch `main`, no build command, `npm run deploy:ci`, previews off), taken from the Slice 1 record, not confirmed in docs.

### Slice 21: Session cards report themselves from the plugin's hooks ([slice](slices/21-plugin-session-cards.md))

- [session] `plugin/hooks/hooks.json` exec form and the PostToolUse tool name `mcp__plugin_agent-board_agent-board__report_progress` not seen in a live session. Tried 2026-11-19: the hooks file and tool name are not visible from the board. (live check 2026-12-02: unreachable: this machine registers the server as `agent-board`, so the plugin-form tool name never appears (exec-form hooks ran))
- [session] In a live session an open question survives Stop and is cleared by the next prompt (UserPromptSubmit/PostToolUse close of waiting items, added by the check pass). Tried 2026-11-19: needs an open question in a controlled session. (live check 2026-12-02: unreachable: needs an open question in an interactive session)

### Slice 20: A Claude Code plugin and a setup guide ([slice](slices/20-plugin-connect.md))

- [owner] A fresh Claude Code on another machine, given only the README sentence, connects and shows a card.
- [session] Auto-update delivers a change to an installed client after a merge. Tried 2026-11-19: needs a later merge to observe. (live check 2026-12-02: unreachable: the plugin did update at 03:55Z to e382fe9, but nothing shows whether auto-update or a scripted update did it (follow-up in Slice 20))
- [session] The stdin-from-a-file form of `claude plugin configure --values-stdin` in `docs/setup/connect.md` step 4 was not run (only the pipe form was). Tried 2026-11-19: the configure form was not run. (live check 2026-12-02: unreachable: running `claude plugin configure` would rewrite the owner's plugin options)

### Slice 18: Every AI that connects to the board is told how to report ([slice](slices/18-agent-setup.md))

- [chat] Whether a claude.ai chat shows the server's instructions to the model. Check: a new chat with only the connector (no pasted text) opens a `my-chats` card. If it does, the owner's pasted instruction can be removed.

### Slice 16: Claude chat and Claude Design report to the board, and their use counts ([slice](slices/16-chat-reports.md))

- [owner] The same instruction in a Claude Design session (Claude Design calling the connector is unproven; see the first Work item). Asked of the owner only after Slice 19 is built.
- [owner] Claude Design and custom connectors are unproven in the docs.
- [chat] The claude.ai settings path in `docs/clients.md` (*Claude chat*: Settings, "Your Claude", Instructions) was never read from the live site (feedback loop 2026-11-17-1826).

### Slice 15: One collapsible block per project, done work always folded ([slice](slices/15-project-blocks.md))

- [owner] The owner compares the deployed board on the phone and on the desktop with the mock (`BoardV2`, `BoardV2Dark`, `PhoneV2`, `PhoneV2Light`, `PhoneV2Drawer`, `StatesV2`).
- [owner] The "Other open items" group (not in the mock) is kept; the owner says whether to keep it.

### Slice 14: Untested checks live inside their slice, and problems get their own list ([slice](slices/14-checks-in-slice.md))

- [chrome] On the deployed board after a real doc sync: no card per check, and the header total equals the count line in `plan.md` (needs the config repo's client to send `checks`). Tried 2026-11-19: FAIL as read: there is no card per check, but the board header shows 71 checks for the config repo against 73 in its plan and unverified.md on `origin/main`, maybe sync lag since 10:45Z; rerun after the next sync. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [owner] The owner compares the deployed page with `BoardV2.dc.html` and `BoardV2Dark.dc.html`.

### Slice 13: A session card says what it is doing and what it needs ([slice](slices/13-session-cards.md))

- [owner] The owner's comparison of the deployed page with the mocks.
- [chrome] The drawer history of a working card with several events, in a browser. Tried 2026-11-19: the drawer history was not opened. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [chrome] The 1.5px border (renders as 1px in the browser run). Tried 2026-11-19: the border was not measured. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [chrome] The seeded question's drawer history shows each event once (the doubled row was fixed after the browser run and not re-run). Tried 2026-11-19: the seeded question is gone, so it was not re-run. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)

### Slice 11: Slice parts: progress bar on the slice, click through to the active part ([slice](slices/11-slice-parts.md))

- [session] On the deployed board after a real document sync and a real agent run, a slice shows its bar and the click lands on the part the agent holds (needs the deploy and a client that sends parts). Tried 2026-11-19: no client sending parts was seen. (live check 2026-12-02: unreachable: no client sends parts)
- [phone] The follow link row on the phone tile (44 px row, text #E8EAEE) was not measured in the browser run. Tried 2026-11-19: phone Chrome stops at the Access sign-in. (live check 2026-12-02: unreachable: phone Chrome on the S21 still stops at the Cloudflare Access sign-in (device-test, 08:16Z))
- [phone] The 1.5 px circle border on a screen with pixel ratio 2 or more. Tried 2026-11-19: phone Chrome stops at the Access sign-in. (live check 2026-12-02: unreachable: phone Chrome on the S21 still stops at the Cloudflare Access sign-in (device-test, 08:16Z))

### Slice 10: Task steps and the active work page ([slice](slices/10-task-steps.md))

- [phone] The phone tile bar gap reads 2 px where the slice says "4 gap" (ambiguous). (live check 2026-12-02: unreachable: phone Chrome on the S21 still stops at the Cloudflare Access sign-in (device-test, 08:16Z))
- [chrome] Dark desktop (no artboard). (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [chrome] The loading blocks' colours and the failed card against the mock. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)

### Slice 9: What 1% of the cap costs, per model ([slice](slices/09-cap-cost-estimate.md))

- [chrome] On the deployed board after some days of real reports: the estimate for a model that ran alone matches a hand calculation from the page's own numbers. Tried 2026-11-19: no hand calculation for a model that ran alone was done. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [chrome] Dark desktop values. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [chrome] Pixel-level chart marks. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)
- [phone] The page on the owner's phone. Tried 2026-11-19: phone Chrome stops at the Access sign-in. (live check 2026-12-02: unreachable: phone Chrome on the S21 still stops at the Cloudflare Access sign-in (device-test, 08:16Z))

### Slice 8: Usage reports: tokens per model, cap readings, usage page ([slice](slices/08-usage-reports.md))

- [session] Thinning from the live cron. Tried 2026-11-19: thinning is not observable. (live check 2026-12-02: unreachable: thinning is not observable)
- [phone] The page on the owner's phone through Access, against the mock. Tried 2026-11-19: phone Chrome stops at the Access sign-in. (live check 2026-12-02: unreachable: phone Chrome on the S21 still stops at the Cloudflare Access sign-in (device-test, 08:16Z))

### Slice 5: OAuth so claude.ai can use the MCP server ([slice](slices/05-remote-mcp.md))

- [owner] The same question ("what's waiting for me on the agent progress board?") from the claude.ai app on a phone. Seen by the owner 2026-11-16: the connector added and the question answered in a claude.ai chat; the device was not said.
- [session] A static bearer token with `public_origin` set and a different request host still gets through (check-2 finding 8). Tried 2026-11-19: a static-token request from a different host cannot be sent without changing config. (live check 2026-12-02: unreachable: a static-token request from another host needs a config change)

### Slice 7: Stale detection ([slice](slices/07-stale-detection.md))

- [chrome] A stale item recovers on its next report, on the live board. Tried 2026-11-19: the stale half passed (a killed session turned stale); no recovery was seen in the window. (live check 2026-12-02: unreachable: no .claude/live-checks.local.json names a Chrome domain)

### Slice 2: Tile board page ([slice](slices/02-tile-board.md))

- [phone] Seeded data shows correctly on the owner's phone, opened from the deployed URL through Access (drawer and waiting strip included). Seen 2026-11-15: the owner opened the page on the custom hostname from a phone, signed in through Access and said "it works on my phone"; what they saw was the leftover test items, not seeded data. Not seen: the seeded data, drawer and waiting strip on the phone. Tried 2026-11-19: phone Chrome stops at the Access sign-in. (live check 2026-12-02: unreachable: phone Chrome on the S21 still stops at the Cloudflare Access sign-in (device-test, 08:16Z))
- [owner] The seed script run against the deployed Worker. Note 2026-11-16: the live board now holds real items, so a seed run there would break the rule in `plan.md` (a check that writes to the live board writes a handful of rows and removes them in the same run); it needs a decision first.

### Slice 6: Reporting from Claude Code cloud sessions ([slice](slices/06-cloud-sessions.md))

- [cloud] A slice built in a cloud session updates its tile; waits for the first deploy and the client
  in the owner's config repo. (live check 2026-12-02: unreachable: no cloud session could be started from this unattended run; an Agent launch with remote isolation ran in a local worktree instead)
- [cloud] How a network secret reaches an outgoing request: read the docs' "Add network secrets"
  section and try it in one real cloud session (client author). (live check 2026-12-02: unreachable: no cloud session could be started from this unattended run; an Agent launch with remote isolation ran in a local worktree instead)

### Slice 3: Client handover: tool reference and client guide ([slice](slices/03-reporter.md))

- [session] A client written only from the guide reports a real run and its tiles move live (the deploy has happened and `plugin/` is a client; plan-cleanup 2026-11-26: reading a real run's tile live is not a reason to keep the slice open). (live check 2026-12-02: unreachable: no client written only from the guide exists)
