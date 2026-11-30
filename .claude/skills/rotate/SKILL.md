---
name: rotate
description: >
  The command center's /rotate shortcut (also: rotate): one row per session: context, break-even calls, at a checkpoint or not, and a verdict; with go, asks each "rotate" session to write its brief and release its baton. Printed by code from one
  snapshot, the same way every time. Use only in the command center, when the owner types
  the word.
argument-hint: "[#N | name] [go]"
---

# /rotate

The contract is `engineering/workflow/communication.md` §Shortcut words. Never improvise an answer.

1. **Snapshot.** Save `list_sessions` (`mine: true`, `limit: 40`) as `sessions`, then add `external_metadata.context_usage` from one `get_session` per live session that is not a desk or the command center. Put today's count of sessions started and the day's cap in `budget` if you know them. Write it, with `"now"` set to the current ISO time, to
   `.scratch/cc-snapshot.json` (shape: the `Snapshot` type in `tools/cc-query-core.mjs`).
2. **Answer.** Run `node tools/cc-query.mjs --snapshot .scratch/cc-snapshot.json rotate "$ARGUMENTS"`
   (quoted: a bare `#N` would start a shell comment)
   and paste its output verbatim in a fenced block.
3. **Calls.** If the output ends with a `CALLS` block, make exactly those calls and no others:
   `CALL send_message <session> "<text>"` → `send_message` with that text; `CALL archive_session
   <session>` → `archive_session`; `RUN node tools/merge-question.mjs '…'` → run it and send its
   questions in one `AskUserQuestion`, exactly as built (`engineering/workflow/merging.md`
   §Merging). Nothing merges on the word alone. Report each call's outcome in one line.
