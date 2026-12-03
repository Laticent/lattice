---
group: Build & bundle
---
Build Lattice Symbols, the fallback face every font stack names right after the deck's face: fetch the pinned Inter, JetBrains Mono, Noto Sans Math and Noto Sans Symbols sources once (cached in `~/.cache/lattice-symbol-font`), cut the five unicode-range woff2 slices into assets/fonts/, and write lib/fonts/glyph-coverage.generated.js (the slices' ranges, and every code point a bundled face covers, which the `uncovered-glyph` lint reads). `-- --coverage` rewrites only the table from the woff2 on disk, after adding or changing any face; `-- --check` fails when the table is stale, and `fonts:check` runs the same check in the build.
