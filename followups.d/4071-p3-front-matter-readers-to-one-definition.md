---
origin: 4071
priority: P3
recorded: 2026-12-12
area: engine
severity: low
swimlane: engineering/decisions/2026-11-28-slide-spine-on-segno.md §9 slice 3
deferred: off-path — S8 moved every SPLITTER and every named front-matter pattern to the kernel; the inline YAML readers below each need a read of how they use the match, and the export ones change exported bytes (owner sign-off). Same on main
source: https://github.com/Laticent/lattice/pull/4071
---

# About thirty inline front-matter readers still spell their own pattern

```text
  P3 · [no ticket] read every front-matter key through `deckFrontMatter` (lib/core/slide-boundaries.mjs)
       seen      — after S8 (#4071), the splitters and the named FRONT_MATTER constants in lib/authoring,
                   lib/diagnostics and docs/src read the engine's fence through one function. Still inline:
                   about 20 YAML reads in lib/authoring/lint-core.js (`source.match(/^---\r?\n([\s\S]*?)\r?\n---/)`
                   and variants with a BOM, `[ \t]*` or a required line end), lib/authoring/code-format/plan.mjs,
                   lib/authoring/notes-migrate.mjs, and in export lib/export/marp-bundle.js, marp-bleed-ink.js and
                   deck-assets.js. They disagree at the edges (a BOM, `---   `, a lone CR).
                   List them: grep -rnE "/\^(\\uFEFF\?)?---" lib --include=*.js --include=*.mjs
       why now   — a deck with a BOM or a `---   ` closer can read one key in the lint and another in the engine.
       where     — the files above; the helper is `deckFrontMatter(source)` → `{ end, yaml }`.
       done when — each reader takes `deckFrontMatter`, lint output is byte-identical on the corpus, and the
                   export ones ship with dark and light renders for the owner's sign-off.
       evidence  — the corpus diff (lint, review, Coach) before and after; the regex census drops each pattern.
       verify    — tier 1: one checker.
```
