---
"@laticent/lente": minor
---

A document's sections and panes can now be moved, copied, deleted, swapped and rewritten as one exact, all-or-nothing change.

`applyOps` takes five new ops (the state machine note §2.3). `section.move`, `section.copy` and `section.delete` apply the
same op to every unit of a section's run, named by its opener (`{ section: <id> }`); a section lands between sections,
never inside one, and `after: null` is the first section's place. `pane.swap` and `pane.replace` edit a unit's two panes
through three new optional writer hooks (`panes`, `swapPanes`, `replacePane`); the unit must hold exactly two panes before
and after. A section op's receipt counts its units (`units`), and a section copy's `made` names the new opener. Refusals
and the result check work as they do for the slide ops.
