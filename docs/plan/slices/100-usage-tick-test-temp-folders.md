### Slice 100 — The usage-tick tests leave no folders in the temp folder

*Planned 2027-01-01.*

**Untried:** none

**Analytics:** none: test code only, nothing a user of an app sees changes

**Touches:** `plugin/scripts/usage-tick.test.mjs` (under 20 lines)

**Waits for:** none

## Why

Read on `origin/main` (2027-01-01), `plugin/scripts/usage-tick.test.mjs`:

- `beforeEach` makes three temp folders for every test (lines 153-155: `usage-tick-claude-`, `usage-tick-state-`, `usage-tick-task-`). Nothing removes them: the file has no `afterEach`, and its only `after` closes the server (line 148).
- `stateB` (`usage-tick-state-b-`, line 242) is removed at line 253 only when the test gets that far.
- `callerDir` (`usage-tick-caller-`, line 486) is removed at line 491 only when the test gets that far.

The folder `usage-tick-locked-` is already removed in a `finally`, and `usage-tick-no-such-folder` is never made.

## Decisions

- The test file removes what it makes, also after a failed test: an `afterEach` removes the three `beforeEach` folders, and `stateB` and `callerDir` are removed by `t.after`.
- Every added removal uses `recursive`, `force` and `maxRetries` with a `retryDelay`, because a detached run can still hold a file for a moment on Windows.
- What each test checks stays unchanged. The `rmSync(callerDir, { recursive: true, force: false })` call and its `existsSync` assert stay as they are; they are the test. The `t.after` only catches a run that failed before them.
- No production file changes.

## Work

- [ ] **1.** Add the `afterEach` for `claudeDir`, `stateDir` and `taskRoot`.
- [ ] **2.** Remove `stateB` and `callerDir` with `t.after`.

## Verification

- Make a new empty folder, point `TEMP`, `TMP` and `TMPDIR` at it, run `node --test plugin/scripts/usage-tick.test.mjs`: every test passes and the folder is empty afterwards.
