---
---

The command center's merge and relay menus are built by code, so no option the owner picks can trip the gate that reads it.

- `tools/merge-question.mjs` labels use a title's leading words only up to the first one that holds, stops or
  would make the merge gate misread an answer ("before", "wait", "maybe"), instead of refusing the question:
  35 of 1,114 real adjacent title pairs refused before, none now, and no label says the opposite of its title.
- `tools/relay-question.mjs` builds take-over and release menus from parts, checks each label against
  `tools/relay-word.js`'s own patterns, and puts a recommendation in the description, so a "(Rec.)" mark can no
  longer void the owner's pick.
- The gates are unchanged.
