### Slice 99 — Token counts come from each session's own hooks, never from a scan of all session files

*Built 2026-12-30 in one cloud batch (items 2 to 5), PR #331; the check after release is not yet verified.*

**Untried:** which record paths and ids Claude Code really puts in the hook input of SessionStart, SubagentStart, SubagentStop, Stop and SessionEnd in `claude -p`, and whether the last lines are already in the file when Stop and SubagentStop fire

**Analytics:** none: board plumbing, no screen or choice a user sees changes

**Touches:** `plugin/scripts/usage-tick.mjs` (over 20 lines), `plugin/scripts/usage-tick.test.mjs` (over 20 lines), `plugin/scripts/usage-report.mjs` (over 20 lines), `plugin/scripts/usage-report.test.mjs` (over 20 lines), `plugin/scripts/cap-reading.mjs` (under 20 lines), `plugin/scripts/hooks/session-identity.mjs` (under 20 lines), `plugin/scripts/hooks/session-done.mjs` (under 20 lines), `plugin/scripts/hooks/goal-reminder.mjs` (under 20 lines), `plugin/scripts/hooks/hook-input.mjs` (under 20 lines), `plugin/scripts/hooks/hooks.test.mjs` (over 20 lines), `plugin/hooks/hooks.json` (under 20 lines), `test/pluginRules.test.ts` (under 20 lines), `.claude/settings.json` (under 20 lines), `docs/setup/cloud.md` (under 20 lines), `docs/clients.md` (under 20 lines), `docs/plan/slices/99-usage-from-own-session.md` (over 20 lines)

**Replaces:** the all-files scan in `plugin/scripts/usage-tick.mjs`:
- Token reports for every session on the machine: each session now reports only itself and its own helpers (item 2).
- Tokens of a crashed or killed session, found by a later scan: found through the open list (item 3).
- Task heartbeat for cards reported through `report-progress.mjs`, and the refresh of that task file's age: kept, sent by the session's own hooks, at most every 5 minutes per session (item 4).
- Plan cap reading (option `read_plan_cap`, off by default): kept, at most every 15 minutes per account (item 4).
- Identity file kept fresh while the session works (`touchIdentity`): kept, for the hook's own session (item 4).
- Option `report_usage` off sends no tokens and no cap reading, the heartbeat still goes, and turning it on sends only what comes later: kept (items 2 and 4).
- History copied into a new record file is never counted: kept (item 2).
- `label`, `agent_kind`, `step`, `task_key`, `environment`, `account`, the fail-open rule and the detached background run: kept unchanged.
- The lock file, its refresh per file, `usage-tick-state.json` and `--force`: dropped on purpose.

## Why

Read on the owner's PC on 2026-12-30:

- Every Stop and SubagentStop started a run that checked all of about 22,700 session files; 79 of them had changed in the last hour. The run refreshed its lock file once per session file, with two reads and one time stamp each.
- A 120 s Defender recording showed about 81,700 scans of the two `usage-tick.lock` files, 30% of Defender's scan time, on a PC at 100% CPU.
- The two Claude accounts share one `projects` folder, so both sent every session under their own label. 13,114 series were sent by both, 12,986 with the same totals, and the board adds them up.
- Nothing on the board's normal cards needs the scan: steps, done and waiting come from the sessions' reports and the other hooks. No written reason for reading all files was found.

## Decisions

Owner, 2026-12-30:

1. Only the board and active work must be up to date. Token counts may be an hour late.
2. A crashed or killed agent's tokens are counted within about an hour, from a short list of sessions that are still open ("1,2 ok").
3. The plan limit reading may be up to 15 minutes old while something runs ("1,2 ok").
4. History already counted twice stays as it is ("leave them"). No clean-up, no migration.

Desk decisions (planning session, 2026-12-30):

- **No shared state and no lock.** One small state file per record file, under the plugin's own state folder: `usage-open/<session id>/main.json` and `usage-open/<session id>/<agent id>.json`, each written to a temp file and renamed. The folder listing is the open list. Two runs on one file may race: each saved state is complete in itself and the board's totals are running totals, so the last writer winning loses nothing.
- **A lost or removed state is harmless.** The file is then read once from zero and gives the same or a larger running total.
- **Copied history** (a fork) is left out by the record file's own creation time: lines stamped earlier than that, less one minute, are not counted. A file system with no creation time applies no cutoff.
- The projects folder is never listed. Paths come from hook input, or for helpers from that session's own `subagents` folder (`subagentsDir`).
- The entry script keeps its name and place, because cloud sessions run it from a pinned download.
- **Callers outside the plugin keep working** (found 2026-12-30): a watcher script on the owner's PC starts `usage-tick.mjs --force` on a timer with no input, and cloud sessions call it from a hook. `--force` stays accepted and ignored. A call with no input, empty input or a closed stdin never waits for input: it does only the catch-up and the cap reading, each behind its own time stamp.
- Cloud downloads a fixed list of five scripts (`usage-tick.mjs`, `report-progress.mjs`, `usage-report.mjs`, `cap-reading.mjs`, `hooks/hook-input.mjs`): `usage-tick.mjs` imports nothing outside that list.
- The catch-up runs on any hook of the account, so with nothing running it waits for the next session.

## Work

1. [x] **Probe the hook input.** *Run 2026-12-30 by the planning session: one `claude -p` run on Windows with one helper, one run only.* Result:
   - All five events fired, in the order SessionStart (`source` startup), SubagentStart, SubagentStop, Stop, SessionEnd (`reason` other). Each carries `session_id` and `transcript_path`.
   - SessionStart: the session's record file did not exist yet, so a missing file at that moment is normal and not "gone".
   - SubagentStart: `agent_id` and `agent_type`, no path of the helper's file. SubagentStop: also `agent_transcript_path`, of the form `<session>/subagents/agent-<id>.jsonl`; that file did not grow after the event.
   - Stop: the session's file still grew a little afterwards (about 2 KB). SessionEnd: it did not grow any more.
   - So the design holds: a helper is complete at SubagentStop, and the last lines of a main session come with SessionEnd or the catch-up.

   The task was: with logging hooks in a throwaway settings file and folder, record the raw input of SessionStart, SubagentStart, SubagentStop, Stop and SessionEnd for one `claude -p` run that starts one helper. Write here: the fields holding the session's and the helper's record path and id, whether SessionEnd fires, and whether the files still grew after Stop and SubagentStop. Interactive runs use the fields the existing hooks already read. No prompt text and no personal data in this file. Slice 88 item 1 needs the same facts.
2. [x] **A session reports itself.** SubagentStop reads that helper's file, sends its totals and marks it finished. A main session is read from its saved offset at most once an hour (on Stop or PostToolUse) and once more on SessionEnd (new hook entry). SessionStart and SubagentStart put the file on the open list; Stop and PostToolUse add a session that is missing, such as one running during the update. The all-files walk, the lock and `--force` are gone. With `report_usage` off nothing is read, and a stamp records the time so that turning it on counts only later lines. Reading runs in the detached background process.
3. [x] **Catch-up from the open list only.** At most once an hour per account, any hook's background run goes over `usage-open/`: a file that grew, or that has unsent totals, is read and sent; a finished or gone file with nothing left is taken off; an unfinished one with no growth for 24 hours is taken off after its last send (a later hook puts it back). A failed send stays on the list.
4. [x] **Heartbeat, identity and cap without the scan**, as in *Replaces*, each behind its own small time stamp file. The PostToolUse check is called inside `goal-reminder.mjs`, so `hooks.json` no longer starts a second node process on every tool call; the script still works when started directly (cloud).
5. [x] **Old state and docs.** `usage-tick-state.json`, `usage-tick.gate` and `usage-tick.lock` are removed only when none of them changed for 24 hours: a session still on the older plugin version uses them, and losing its state would make it send lower totals, which the board counts as a restart. Update `docs/clients.md`, `docs/setup/cloud.md` (its script list and hooks) and `.claude/settings.json`; list the rules to lift into `plugin/CLAUDE.md` for the index pass.

## Built (batch 1, items 2 to 5)

- `usage-tick.mjs` rewritten: the hook call reads the hook input (never waits for input that does not come), plans jobs from small stamp files and starts a detached run with the input and jobs in `AGENT_BOARD_TICK_INPUT`; the run reads only the files the input names, keeps one state file per record file under `usage-open/`, and runs the catch-up over that list only. The helper path comes from `subagentsFolderOf` / `helperFileOf` (`usage-report.mjs`), which `usage-tick.mjs` loads lazily, so the cloud script list is unchanged. `scanFile` takes `options.minAtMs` (a floor for every read, used when usage is turned on again).
- Rules to lift in the index pass: see *For CLAUDE.md* below.
- Left for the owner's PC: the last Verification line (the check after release); the second ran on 2026-12-31.

## Verification

- `npm run lint`, `npm run typecheck` and `npm test` green. New tests: the projects folder is never listed; a helper's stop sends its totals once; a second stop of a resumed helper sends the larger total; a main session is read at most once an hour and on SessionEnd; two accounts sharing one projects folder each send only their own sessions; a killed session is sent by the hourly catch-up and then leaves the list; a failed send is retried; copied history is not counted; option off then on sends only later lines; heartbeat every 5 minutes and cap every 15; fresh old state files are kept, day-old ones removed.
- A real `claude -p` run with one helper, against a local fake board: one series per file and model, totals equal to a direct sum over the two files, and no read of any other session's file.
- On the owner's PC after release, sessions restarted: a 60 s count of file events on the old lock file is 0, and new samples of each account belong only to its own sessions.

*Results:*

- First line: lint and typecheck exit 0; 1354 vitest and 743 node tests pass on Linux, and the same on Windows after the test fix below.
- Second line, run 2026-12-31 on Windows: one real `claude -p` run with one helper against a local fake board gave 2 series, last totals equal to a direct sum of the two files, no other session's id in any request or in the open list, and no lock file. File reads were not traced, so "no read of any other session's file" is not shown.

*Changed while building:*

- Test-only fix: on Windows one plugin test first failed on and off (2 of 3 runs, then 2 of 6 with logging). A process test ended before its detached run, whose late report reached the next test. The tests now wait for the run's end (`usage-tick.test.mjs`): 15 of 15 and 3 of 3 passed under load, plugin runner 743 of 743.

#### From review

First review: high (`reviews/s99-high.md`), 1 important and 5 small. Second: medium on the fixes (`reviews/s99-medium.md`), 0 important and 4 small. The test fix for high #5 came after the medium review, which read commit 849d258.

- review read: reviews/s99-high.md findings 6/6 "The PostToolUse path passes the whole hook input to `requestTick`"
- review read: reviews/s99-medium.md findings 4/4 "goal-reminder now statically imports"
- Applied #1 (`reviews/s99-high.md`), commit 849d258: `requestTick` passes on only the hook input's known fields, with a test.
- Applied #5 (`reviews/s99-high.md`), test only, because it failed on Windows: the process tests wait for the detached run's end.
- Skipped #2 (`reviews/s99-high.md`): "writes each stamp before the run starts and never undoes it" - small, so it is listed below; only important findings were sent to be fixed.
- Skipped #3 (`reviews/s99-high.md`): "a concurrent run's newer offset, sent marks or `finished` flag can be overwritten" - small, so it is listed below; only important findings were sent to be fixed.
- Skipped #4 (`reviews/s99-high.md`): "so a session killed mid-line never reaches the 24-hour idle removal" - small, so it is listed below; only important findings were sent to be fixed.
- Skipped #6 (`reviews/s99-high.md`): "No test shows that a PostToolUse input reaches" - small, so it is listed below; only important findings were sent to be fixed.
- Skipped #1 (`reviews/s99-medium.md`): "A stamp is written before the background run is spawned" - small, and the same defect as the second finding of the high review, listed below once.
- Skipped #2 (`reviews/s99-medium.md`): "so a resumed session can be dropped at the next catch-up" - small, so it is listed below; only important findings were sent to be fixed.
- Skipped #3 (`reviews/s99-medium.md`): "goal-reminder now statically imports" - small, so it is listed below; only important findings were sent to be fixed.
- Skipped #4 (`reviews/s99-medium.md`): "heartbeats are claimed only for a session id from a hook event" - small, so it is listed below; only important findings were sent to be fixed.

#### Small review findings (not fixed)

- plugin/scripts/usage-tick.mjs:205 a job's time stamp is written before the run starts and never undone, so a failed start loses that job for its whole gap (reviews/s99-high.md #2; reviews/s99-medium.md #1)
- plugin/scripts/usage-tick.mjs:632 `refreshEntry` saves without re-reading, so a concurrent run's newer offset, sent marks or `finished` flag can be overwritten (reviews/s99-high.md #3)
- plugin/scripts/usage-tick.mjs:614 an unterminated last line keeps moving `lastGrowAt`, so a session killed mid-line stays on the open list (reviews/s99-high.md #4)
- plugin/scripts/hooks/goal-reminder.mjs:197 no test shows that only PostToolUse reaches `requestTick`, or that a failing one leaves the reminder intact (reviews/s99-high.md #6)
- plugin/scripts/usage-tick.mjs:409 `registerFiles` does not reopen a `finished` entry, so a resumed session can be dropped at the next catch-up (reviews/s99-medium.md #2)
- plugin/scripts/hooks/goal-reminder.mjs:17 the static import of `usage-tick.mjs` means a load error there also stops the goal reminder (reviews/s99-medium.md #3)
- plugin/scripts/usage-tick.mjs:223 a call with no hook input plans no heartbeat, so a session with silent hooks is not kept fresh by a timer (reviews/s99-medium.md #4)

#### For CLAUDE.md

For `plugin/CLAUDE.md`, not the root file, which is over its 20,000-byte budget.

- Usage is read only from the files a hook's input names and from the open list `usage-open/<session>/<file>.json`; never list or walk the projects folder (`usage-tick.mjs`) (Slice 99: docs/plan/slices/99-usage-from-own-session.md).
- One state file per record file, written to a temp file and renamed; no lock and no shared state. A total is never sent lower than one already sent (`foldPrevious`) (Slice 99: docs/plan/slices/99-usage-from-own-session.md).
- Copied history is left out by the record file's creation time less a minute (`birthFloorOf`); a file system with no creation time applies no cutoff (Slice 99: docs/plan/slices/99-usage-from-own-session.md).
- The hook call loads no heavy module; `usage-tick.mjs` imports nothing outside the cloud script list; jobs and their stamps are only `planJobs` (Slice 99: docs/plan/slices/99-usage-from-own-session.md).
- The PostToolUse check runs inside `goal-reminder.mjs`; `--force` is accepted and ignored (Slice 99: docs/plan/slices/99-usage-from-own-session.md).
- The older `usage-tick-state.json`, gate and lock are removed only when all are a day old (`removeOldState`) (Slice 99: docs/plan/slices/99-usage-from-own-session.md).
- A test that starts the real usage script waits for the detached run's last effect on the state folder (`detachedRunEnded`, `usage-tick.test.mjs`); a late report otherwise lands in a later test (Slice 99: docs/plan/slices/99-usage-from-own-session.md).

#### Not yet verified

- [session] After release, sessions restarted, on the owner's PC: 0 file events on the old lock file in 60 s, and each account's new samples come only from its own sessions.
- [session] A real run reads no other session's record file (file reads were not traced).
- [session] An interactive session reports itself (covered by automated tests only).
- [session] The hourly catch-up in a real run (covered by automated tests only).
- [cloud] The hooks in a real cloud session, and whether the detached send finishes before the VM pauses (`docs/setup/cloud.md`).
