---
name: meter
description: >
  The command center's /meter shortcut (also: meter, usage): the weekly usage meter in 4 fixed lines: usage %, reset time, burn per hour, projected % at reset, plus the owner's deadline and the usage projected at it when engineering/fleet/project.json sets one; then the spend by line of work, by session and by activity. Printed by code from one
  snapshot, the same way every time. Use only in the command center, when the owner types
  the word.
---

# /meter

The contract is `engineering/workflow/communication.md` §Shortcut words. Never improvise an answer.

1. **Snapshot.** Read this session's own newest `rate_limit_event` (`list_events` on your own session id, `kinds: ["rate_limit_event"]`, `limit: 100`) and put `unifiedWindows.seven_day.utilization`, `resetsAt` (as ISO) and the event's own `created_at` (as `read_at`: when usage was measured) in `usage`. If there is none, leave `usage` out: the answer then says unknown, never a guess. Write it, with `"now"` set to the current ISO time, to
   `.scratch/cc-snapshot.json` (shape: the `Snapshot` type in `tools/cc-query-core.mjs`).
   For the spend block, list the live sessions (`list_sessions`, `mine: true`, `limit: 100`, paged to the
   end) and put each one's `get_session` record in `sessions`: its `external_metadata.usage` carries
   `cost_usd` and the token counts. `get_session` only reads; never `send_message` a session to ask.
   With no `sessions`, the answer is the four usage lines alone.
2. **Answer.** Run `node tools/cc-query.mjs --snapshot .scratch/cc-snapshot.json meter "$ARGUMENTS"`
   (quoted: a bare `#N` would start a shell comment)
   and paste its output verbatim in a fenced block.
3. **Calls.** If the output ends with a `CALLS` block, make exactly those calls and no others:
   `CALL send_message <session> "<text>"` → `send_message` with that text; `CALL archive_session
   <session>` → `archive_session`; `RUN node tools/merge-question.mjs '…'` → run it and send its
   questions in one `AskUserQuestion`, exactly as built (`engineering/workflow/merging.md`
   §Merging). Nothing merges on the word alone. Report each call's outcome in one line.
