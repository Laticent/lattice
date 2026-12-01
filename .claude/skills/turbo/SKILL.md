---
name: turbo
description: >
  The command center's /turbo shortcut (also: turbo): whether turbo or auto mode is on and since
  when, usage against the 50% cutoff, merges done under it, and the next batch that may merge in
  parallel. `/turbo on` and `/turbo off` only print the word to type. Printed by code from one
  snapshot, the same way every time. Use only in the command center, when the owner types /turbo
  (never on a plain "turbo on" or "turbo off" turn: those are the merge gate's words).
---

# /turbo

The contract is `engineering/workflow/communication.md` §Shortcut words, and turbo itself is
`engineering/workflow/merging.md` §Merging, "Turbo mode". Never improvise an answer.

1. **Snapshot.** Read this session's own newest `rate_limit_event` (`list_events` on your own session id, `kinds: ["rate_limit_event"]`, `limit: 100`) and put `unifiedWindows.seven_day.utilization`, `resetsAt` (as ISO) and the event's own `created_at` (as `read_at`) in `usage`; leave `usage` out if there is none. Write it, with `"now"` set to the current ISO time, to
   `.scratch/cc-snapshot.json` (shape: the `Snapshot` type in `tools/cc-query-core.mjs`).
2. **Answer.** Run `node tools/cc-query.mjs --snapshot .scratch/cc-snapshot.json turbo "$ARGUMENTS"`
   (quoted: a bare `#N` would start a shell comment)
   and paste its output verbatim in a fenced block. The tool reads the mode from this session's
   transcript with the merge gate's own code, so it says what the gate would decide.
3. **Never switch it yourself.** `/turbo on` and `/turbo off` print the exact word; only the owner's
   own typed `turbo on` or `turbo off` changes the mode. There are no calls to make.
