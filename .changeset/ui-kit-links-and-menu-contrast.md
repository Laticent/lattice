---
"@laticent/lattice": patch
---

Ui kit fixes: a button, badge, card or breadcrumb rendered as a link keeps its own color and has no underline, with or without Tailwind's Preflight. A plain link inside `.lx-ui` now takes the text around it too, as it does under Preflight: give a link in running text its own class, such as `text-primary underline`. In a dropdown or app menu, the shortcut and the second line on the highlighted row now meet AA contrast, in the Studio too. A `help-tip`'s open note has a name for screen readers.
