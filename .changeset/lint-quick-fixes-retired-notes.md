---
"@laticent/lattice": minor
---

Old note comments now fix themselves. `say:`, `caption:`, `describe:`, `reader:` and `note:` comments, and a front-matter `say:` map, are each rewritten as the note `lattice migrate notes` writes (`<!-- @say{…} -->` and the others), one comment at a time: a plain comment you keep stays as it is. `lattice lint --fix` applies them, and so does the Studio. Three more retired lines get a fix: `pagination: skip` or `hold` becomes `false`, which renders the same; a stale `autosplit:` line and a deck-level `overflow-marker:` line are deleted. `@Say{…}` is lowercased to `@say{…}`.

In the Studio, a lint card now offers **Fix all N in this deck** next to **Quick fix** when its rule has two or more fixable findings: every fix of that rule as one undoable edit.
