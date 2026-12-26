### Slice 97 — A refused question leaves the session's task status alone

*Planned 2026-12-26, a review follow-up of an earlier plugin slice.*

**Status:** planned

**Untried:** none

**Analytics:** none: nothing a user sees changes

**Touches:** `plugin/scripts/report-progress.mjs` (under 20 lines), `plugin/scripts/report-progress.test.mjs` (over 20 lines)

**Migrations:** none

**Why.** `main()` writes the session's task file before it calls the board. For `ask_human` the status written is always `waiting`, so when the board refuses the call or cannot be reached, a stored `in_progress` or `blocked` is already replaced and heartbeats stop, while the board shows no question. Read from code on `origin/main` (`07d51fa`), not reproduced.

**Decisions.**

- For `ask_human` only, the task file is written after the board accepted the call. Refused or failed: the file stays exactly as it was, and none is created.
- Every other tool keeps writing the task file before the call.
- An accepted `ask_human` still sets `waiting`, also over a stored `blocked`; resolving the question resumes as before.
- The reporter still fails open: exit 0 and the same stderr line for a skipped call.

**Work.**

- [ ] 1. Move the task file write for `ask_human` behind the accepted call in `plugin/scripts/report-progress.mjs`.
- [ ] 2. Tests that run the script, next to the existing task file status test: accepted; refused by the board with `blocked` and with `in_progress` stored; board not reachable; no task file created by a refused question.
