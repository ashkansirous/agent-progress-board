# Finished slices

Rows moved out of `plan.md`'s status table once built.

| Slice | Title | Status | PR | Issue | File |
| --- | --- | --- | --- | --- | --- |
| 1 | Worker + D1 items store behind an MCP endpoint | verified | #31 | | [01](../slices/01-items-api.md) |
| 2 | Tile board page | built | #35 | | [02](../slices/02-tile-board.md) |
| 7 | Stale detection | built | #41 | | [07](../slices/07-stale-detection.md) |
| 4 | Doc sync: `sync_snapshot` tool | built | #34 | | [04](../slices/04-doc-sync.md) |
| 3 | Client handover: tool reference and client guide | built | #36 | | [03](../slices/03-reporter.md) |
| 6 | Reporting from Claude Code cloud sessions | built | #37 | | [06](../slices/06-cloud-sessions.md) |
| 5 | OAuth so claude.ai can use the MCP server | built | #42 | | [05](../slices/05-remote-mcp.md) |
| 8 | Usage reports: tokens per model, cap readings, usage page | built | #53 | | [08](../slices/08-usage-reports.md) |
| 9 | What 1% of the cap costs, per model | built | #57 | | [09](../slices/09-cap-cost-estimate.md) |
| 10 | Task steps and the active work page | built | #60 | | [10](../slices/10-task-steps.md) |
| 11 | Slice parts: progress bar on the slice, click through to the active part | built | #66 | | [11](../slices/11-slice-parts.md) |
| 12 | The MCP endpoint on the board's own hostname | dropped (owner, 2026-11-16) | | | [12](../slices/12-mcp-own-hostname.md) |
| 13 | A session card says what it is doing and what it needs | built | #75 | | [13](../slices/13-session-cards.md) |
| 14 | Untested checks live inside their slice, problems get their own list | built | #78 | | [14](../slices/14-checks-in-slice.md) |
| 15 | One collapsible block per project, done work always folded | built | #82 | | [15](../slices/15-project-blocks.md) |
| 16 | Claude chat and Claude Design report to the board, and their use counts | built | #83 | | [16](../slices/16-chat-reports.md) |
| 17 | Parallel worktrees do not share an e2e server; scratch scripts do not fail lint | built | #90 | | [17](../slices/17-test-isolation.md) |
| 18 | Every AI that connects to the board is told how to report (server instructions, setup guide) | built | #94 | | [18](../slices/18-agent-setup.md) |
| 20 | A Claude Code plugin and a setup guide: any Claude Code connects itself to a board | built | #99 | | [20](../slices/20-plugin-connect.md) |
| 24 | Set up your own board: a guide Claude follows | built | #100 | | [24](../slices/24-own-board-guide.md) |
| 21 | Session cards report themselves from the plugin's hooks | built | #101 | | [21](../slices/21-plugin-session-cards.md) |
| 23 | Plan documents sync, an optional plugin part | built | #103 | | [23](../slices/23-plugin-plan-sync.md) |
| 22 | Token usage and cap readings from the plugin | built | #104 | | [22](../slices/22-plugin-usage.md) |
| 19 | The owner can get the chat instruction text without a token | built | #110 | | [19](../slices/19-chat-text.md) |
| 26 | The "all kinds" cost figure stays steady across a weekly reset | built | #115 | | [26](../slices/26-mix-after-reset.md) |
| 28 | Cloud and VM sessions report their usage under their own label; the main machine gets a name | built | #114 | | [28](../slices/28-cloud-usage.md) |
| 27 | Every "Needs you" card says what is needed, for which work, and why; no card when nothing is asked | built | #109 | | [27](../slices/27-needs-you-cards.md) |
| 30 | The plugin's usage and cap scripts: review leftovers | built | #130 | | [30](../slices/30-usage-script-fixes.md) |
| 29 | Session cards keep background agents' state right | built | #129 | | [29](../slices/29-agent-state-fixes.md) |
| 31 | Plan sync and waiting cards read the documents and transcripts right | built | #131 | | [31](../slices/31-sync-and-waiting-text.md) |
| 38 | Browser tests that don't flake | built | #132 | | [38](../slices/38-steady-browser-tests.md) |
| 42 | A built slice whose checks are untried shows as built, not in progress | built | #139 | | [42](../slices/42-built-not-in-progress.md) |
| 37 | Access answers, ending a grant, and the setup page's leftovers | built | #136 | | [37](../slices/37-access-and-grants.md) |
| 32 | Open questions are counted and kept right; ask_human can set needs_you | built | #137 | | [32](../slices/32-questions-and-rules.md) |
| 35 | Usage page and cost figures: review leftovers | built | #138 | | [35](../slices/35-usage-page-fixes.md) |
| 36 | Board, Active and drawer pages: review leftovers | built | #144 | | [36](../slices/36-board-page-fixes.md) |
| 39 | Steps are a tree: sub-steps unfold in place, and several can run at once | built | #143 | | [39](../slices/39-step-tree.md) |
| 40 | The plugin puts background agents into the step tree | built | #146 | | [40](../slices/40-agents-in-tree.md) |
| 33 | Doc sync never retypes live work, and checks and parts count right | built | #147 | | [33](../slices/33-sync-and-checks-rules.md) |
| 34 | Storage: queries, events and indexes | built | #150 | | [34](../slices/34-storage-queries.md) |
| 41 | Only a task with an outcome gets a card | built | #151 | | [41](../slices/41-tasks-with-outcome.md) |
| 43 | Owner steps on the board read right: real links, intact names, no needless questions | built | #156 | | [43](../slices/43-owner-cards-read-right.md) |
| 44 | English only, and an owner step reads as a short title plus its steps | built | #160 | | [44](../slices/44-english-only-owner-steps.md) |
| 45 | Review follow-ups left open by the night 2026-11-18-1602 | built | #167 | | [45](../slices/45-night-1602-follow-ups.md) |
| 46 | Follow-ups left open by Slice 45 | built | #172 | | [46](../slices/46-slice-45-follow-ups.md) |
| 47 | Open review follow-ups of Slices 33 to 36, 39 to 41 and 46 | built | #179 | | [47](../slices/47-open-follow-ups.md) |
| 48 | Follow-ups left open by Slice 47 | built | #184 | | [48](../slices/48-slice-47-follow-ups.md) |
| 49 | Follow-ups left open by Slice 48 | built | #198 | | [49](../slices/49-slice-48-follow-ups.md) |
| 50 | Item tools one by one and in batches, archive instead of delete | built | #199 | | [50](../slices/50-batch-and-archive.md) |
| 51 | Bug: blocked step state, true step times, a visible reason when a card reopens; each step time names its source | built | #200 | | [51](../slices/51-blocked-steps-true-times.md) |
| 52 | Spike: rebuild one session's true step timeline from hooks and the transcript | built | #201 | | [52](../slices/52-timeline-spike.md) |
| 53 | Task tools become card steps with times seen by the hooks | built | #205 | | [53](../slices/53-task-tools-steps.md) |
| 54 | Cost per step: model, tokens, peak context, compactions | built | #207 | | [54](../slices/54-step-cost.md) |
| 55 | Process keys, step counts and read tools for analysis | built | #209 | | [55](../slices/55-process-keys.md) |
| 56 | Budgets per process, with a live breach on the card | built | #214 | | [56](../slices/56-process-budgets.md) |
| 57 | Process optimiser: a skill that finds waste in the recorded runs | built | #217 | | [57](../slices/57-process-optimiser.md) |
| 67 | The cap-cost table shows only believable numbers | built (merged 2026-11-27; live checks open) | #231, #232 | | [67](../slices/67-believable-cap-cost.md) |
| 66 | An empty status table must not close doc-synced items | built (merged 2026-12-02; live check open) | #236 | | [66](../slices/66-empty-table-keeps-synced-items.md) |
| 61 | Optimiser detector and discovery follow-ups | built (merged 2026-12-02; live check open) | #235 | | [61](../slices/61-optimiser-follow-ups.md) |
| 63 | Budget hardening: four review follow-ups from Slice 56 | built (merged 2026-12-02) | #237 | | [63](../slices/63-budget-hardening.md) |
| 58 | Archive follow-ups from Slice 50's reviews | built (merged 2026-12-02) | #238 | | [58](../slices/58-archive-follow-ups.md) |
| 68 | Consumption page: what each thread used, by range | built (merged 2026-12-02; live checks open) | #242 | | [68](../slices/68-consumption-by-thread.md) |
| 59 | Step and sync rule follow-ups from Slice 51's reviews | built (merged 2026-12-02; live checks open; check-pass findings in Slice 73) | #243 | | [59](../slices/59-step-and-sync-rule-follow-ups.md) |
| 60 | Process-key review follow-ups (from Slice 55) | built (merged 2026-12-02; live check open) | #247 | | [60](../slices/60-process-key-follow-ups.md) |
| 70 | The optimiser estimates tokens saved per week and sends structured suggestions | built (merged 2026-12-02; live checks open) | #248 | | [70](../slices/70-optimiser-savings-in-tokens.md) |
| 69 | A shipped fix shows on the chart with its measured impact | built (merged 2026-12-02; live checks open) | #246 | | [69](../slices/69-fix-marker-and-impact.md) |
| 64 | A permission-prompt card names the tool and command | built (merged 2026-12-02; live check open) | #251 | | [64](../slices/64-permission-card-names-tool.md) |
| 65 | Task-row and step-cost review follow-ups (from Slices 53 and 54) | built (merged 2026-12-02; 6b, 9a, 9b built in Slice 75; 6a is an owner decision in plan.md, 6c is Slice 78; 8a is Slice 75 item 4's check) | #253 | | [65](../slices/65-step-and-cost-follow-ups.md) |
| 71 | This week's cap and where it is heading | built (merged 2026-12-02; live checks open) | #252 | | [71](../slices/71-week-forecast.md) |
| 62 | A running step reports its cost, so tokens and context breaches show live | built (merged 2026-12-02; live check open) | #256 | | [62](../slices/62-running-step-cost.md) |
| 72 | The optimiser's suggestions on the Consumption page, with their effect on the week | built (merged 2026-12-02; live checks open) | #255 | | [72](../slices/72-suggestions-in-the-page.md) |
| 73 | Slice 59 check-pass follow-ups | built (merged 2026-12-02; live check open) | #259 | | [73](../slices/73-slice-59-check-pass-follow-ups.md) |
| 74 | Consumption threads say what they were: task, role and helpers | built (merged 2026-12-02, release pending batch; live checks open) | #263 | | [74](../slices/74-threads-say-what-they-were.md) |
| 75 | Review follow-ups still open in Slices 29, 44, 60, 65, 69, 70 | built (merged 2026-12-03; item 4 check open) | #268 | | [75](../slices/75-review-follow-ups-29-44-60-65-69-70.md) |
| 76 | Steady plugin tests and sync-docs reads under load | built (merged 2026-12-03; live check open) | #269 | | [76](../slices/76-steady-plugin-tests-and-sync-docs-reads.md) |
| 77 | Open nits F1-F9 from Slice 75 review | built (merged 2026-12-03; migration 0017 drops `idx_items_updated_at`) | #272 | | [77](../slices/77-open-nits-from-slice-75-review.md) |
| 78 | Close the stealIfStale race in the step-cost lock | built (merged 2026-12-03; race narrowed, not fully closed) | #276 | | [78](../slices/78-close-steal-if-stale-race.md) |
| 79 | removeCostFiles leaves .stale- files | built (merged 2026-12-03; plugin-only) | #278 | | [79](../slices/79-remove-cost-files-stale-leftovers.md) |
| 80 | Reuse one translator in the step breach check | built (merged 2026-12-03; web page only) | #282 | | [80](../slices/80-reuse-one-translator-in-breach-check.md) |
| 81 | Optimiser script test: a child node process crashes under load | built (merged 2026-12-03; plugin script only) | #287 | | [81](../slices/81-optimiser-test-child-crash-under-load.md) |
| 82 | Account for the 8 skipped e2e tests | built (merged 2026-12-03; docs only) | #288 | | [82](../slices/82-e2e-skipped-tests-accounted.md) |
| 83 | Plugin scripts end without process.exit after a fetch | built (merged 2026-12-03; plugin script only) | #290 | | [83](../slices/83-plugin-scripts-no-exit-after-fetch.md) |
| 84 | Step-cost lock: close the gap Slice 78 left (low) | built (merged 2026-12-03; plugin script only) | #293 | | [84](../slices/84-step-cost-lock-mutual-exclusion.md) |
| 85 | Plugin scripts: tests that prove Slices 83 and 84 | built (merged 2026-12-04; plugin tests only) | #297 | | [85](../slices/85-plugin-exit-and-lock-test-gaps.md) |
| 86 | Usage and capacity per Claude account, with a combined view | built (merged 2026-12-06) | #304 | | [86](../slices/86-per-account-usage.md) |
| 87 | An owner's answer in chat closes its Needs-you card at the source | built (merged as PR #308, 85144f4) | #308 | | [87](../slices/87-owner-answer-closes-card.md) |
| 89 | The board files work only under known projects, so no stray groups appear | built (merged 2026-12-10, 2c61df6; live-checked) | #313 | | [89](../slices/89-canonical-projects.md) |
| 99 | Token counts come from each session's own hooks, never from a scan of all session files | built (merged 2026-12-31, 88498d1; checks after release open) | #331 | | [99](../slices/99-usage-from-own-session.md) |
