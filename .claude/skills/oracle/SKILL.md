---
name: oracle
description: >
  The command center's /oracle shortcut (also: oracle): one pass over the whole fleet's work:
  overlaps, duplicate goals, stale plans, work about to be superseded, expired facts and gates that
  just opened, each item tagged decide (the owner) or route (the command center); `/oracle ledger`
  prints each line of work. Printed by code from one snapshot, the same way every time. Use only in
  the command center, when the owner types the word.
---

# /oracle

The contract is `engineering/workflow/communication.md` §Shortcut words, and the oracle itself is
`engineering/workflow/fleet.md` §🔮 Oracle. Never improvise an answer.

1. **Snapshot.** List the live sessions (`list_sessions`, `mine: true`, `limit: 100`, paged to the
   end; their tags name each session's line and PRs). Write them, with `"now"` set to the current ISO
   time, to `.scratch/cc-snapshot.json` (shape: the `Snapshot` type in `tools/cc-query-core.mjs`).
2. **Answer.** Run `node tools/cc-query.mjs --snapshot .scratch/cc-snapshot.json oracle "$ARGUMENTS"`
   (quoted: a bare `#N` would start a shell comment) and paste its output verbatim in a fenced block.
3. **Act.** A `route` item is yours: send the one line it names to that session (`send_message`), once.
   A `decide` item goes to the owner in the next question round, asked once
   (§Questions to the owner). Nothing else.
