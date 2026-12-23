---
"@laticent/lattice": minor
---

A colors package is now a `palette` package. The package type, its folder and the Studio's saved kind all say `palette`, where they said `theme`.

- `lattice packages list --type palette`, `packages export palette/<name>` and `packages remove palette/<name>`. `--type theme` is refused, and the message tells you to use `--type palette`.
- The package store keeps palettes in `~/.lattice/packages/palette/`. The first command that reads the store moves an old `theme/` folder there and rewrites each manifest's `"type"`. If both folders exist, `palette/` is kept and Lattice tells you to merge the old one by hand. A store Lattice can't write is still read where it is, and a manifest that still says `"type": "theme"` reads as a palette wherever it sits.
- A zip or `.lattice` file saved before this release still opens: an old `"type": "theme"` and an old `theme/` or `packages/theme/` folder read as `palette`. A file whose type is neither is refused, and the message lists `palette`.
- The Studio converts saved palettes, and their history, to the new kind the first time it opens. If another tab still has the Library open on the older version, the Library says so instead of waiting; close that tab and try again. A palette exported from the Studio downloads as `<name>.lattice-palette.zip`.
- The built-in finishes are called built-in finishes, not presets, in the finish docs and the Finish studio's code.
