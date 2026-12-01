---
name: merge
description: >
  The command center's /merge shortcut (also: merge): the gate-checked merge question for the PRs named, or every PR with a VERY HIGH card on its current head ("very high"). Printed by code from one
  snapshot, the same way every time. Use only in the command center, when the owner types
  the word.
argument-hint: "<#N … | very high>"
---

# /merge

The contract is `engineering/workflow/communication.md` §Shortcut words. Never improvise an answer.

1. **Snapshot.** Save `list_sessions` (`mine: true`, `limit: 40`) as `sessions`. Write it, with `"now"` set to the current ISO time, to
   `.scratch/cc-snapshot.json` (shape: the `Snapshot` type in `tools/cc-query-core.mjs`).
2. **Answer.** Run `node tools/cc-query.mjs --snapshot .scratch/cc-snapshot.json merge "$ARGUMENTS"`
   (quoted: a bare `#N` would start a shell comment)
   and paste its output verbatim in a fenced block.
3. **Calls.** If the output ends with a `CALLS` block, make exactly those calls and no others:
   `CALL send_message <session> "<text>"` → `send_message` with that text; `CALL archive_session
   <session>` → `archive_session`; `RUN node tools/merge-question.mjs '…'` → run it and send its
   questions in one `AskUserQuestion`, exactly as built (`engineering/workflow/merging.md`
   §Merging). Nothing merges on the word alone. Report each call's outcome in one line.
