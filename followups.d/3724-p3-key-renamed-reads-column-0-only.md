---
origin: 3724
priority: P3
recorded: 2026-12-01
area: engine
severity: low
swimlane: engineering/decisions/2026-11-21-plain-english-key-renames.md
source: https://github.com/Laticent/lattice/pull/3724
deferred: off-path — every KEY_RENAMES row shares it; one fix on its own branch covers all renames
---

# `key-renamed` misses an indented old key, which the engine still reads

```text
  P3 · [no ticket] let findRenamedKeys read an indented old key, as frontMatterName does
       why now   — the engine reads an indented front-matter key (frontMatterName), but
                   findRenamedKeys (lib/authoring/lint-core.js) matches column 0 only, so an
                   indented retired key gets no finding and no --fix, and renders its default.
       evidence  — the #3724 checker: `  tone: rail` gave unknown-tone with a fix on main and
                   gives nothing on #3724; `  mode: boardroom`, `  stamp: tab` and
                   `  progress-rail: x` give nothing on main too.
       why off-path — every KEY_RENAMES row shares it (Q1, D1, Q5); fixing it in one rename's
                   PR would change the others' findings. One fix, its own branch, covers all.
       done when — an indented retired key gets key-renamed with a working --fix, tested for
                   each KEY_RENAMES row.
```
