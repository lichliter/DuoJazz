# DuoJazz quality pass

Improve one reproducible failure in DuoJazz. Use the focus supplied after the command, if any. Read `AGENTS.md` and the relevant part of `README.md` first.

1. Pick two distinct paths within the focus. For an open-ended pass, use recent bug fixes to choose them. Good starting points are saving a pass across a reconnect, stopping a lesson during microphone startup, and reopening the app after an offline update.
2. Give each path to a read-only Cursor subagent in parallel. Include the starting commit, player action, likely modules and relevant tests in each brief. Have each reviewer trace a real caller and return its strongest finding with a file and line, expected and actual behavior, an existing guard it checked, and a deterministic way to reproduce the failure. “No finding” is a valid result.
3. The coordinating agent owns edits. Reproduce the highest-impact finding locally using the existing Node or browser fixtures. If it does not reproduce, try the other finding. If neither reproduces, report what was exercised and finish. For a confirmed failure, add the smallest regression that fails on the starting code, fix the cause, and rerun the same check.
4. Give the diff and reproduction to a fresh read-only reviewer. Ask whether the check exercises the player's path and which existing behavior the fix could break. Resolve concrete objections. Run the release, test, lint and browser checks applicable to the change under `AGENTS.md`, then follow its merge instructions.
5. Report the player-visible effect, before-and-after test results, commit and any captures. Distinguish remaining leads from failures you reproduced. Finish after this pass.
