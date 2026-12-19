---
---

The command center's merge and relay menus are built by code, so no option the owner picks can trip the gate that reads it.

- `tools/merge-question.mjs` keeps a PR title's word in a label only if the merge gate still reads every answer
  as exactly its PRs. A title word the gate reads as a hold or a condition ("before", "wait", "maybe") is left
  out instead of refusing the question: 35 of 1,114 real adjacent title pairs refused before, none now.
- `tools/relay-question.mjs` builds take-over and release menus from parts, checks each label against
  `tools/relay-word.js`'s own patterns, and puts a recommendation in the description, so a "(Rec.)" mark can no
  longer void the owner's pick.
- The gates are unchanged.
