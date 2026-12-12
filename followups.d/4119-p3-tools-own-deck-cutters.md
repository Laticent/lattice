---
origin: 4119
priority: P3
recorded: 2026-12-12
area: infra
severity: low
swimlane: engineering/decisions/2026-11-28-slide-spine-on-segno.md
source: https://github.com/Laticent/lattice/pull/4119
deferred: large — at least twelve dev scripts, each with its own output to diff on the corpus; none is a product surface
---

# The `tools/` scripts that cut a deck with their own regex read Lente's views instead

```text
  P3 · [no ticket] point each tools/ script that splits a deck on its own `---` regex at Lente's views
       why now   — spine §9 slice 6 lists "the tools/ scripts that cut on their own regexes". #4119
                   moved the product's render readers (rendered-index.ts) onto Lente's `rendered`
                   order and `pageOf`; the dev scripts still count written slides their own way, and
                   miss `***`, a fenced `---` and heading splits the engine makes.
       where     — `grep -rnE "split\(/\^---|/\^---\$/m" tools/` lists them; each reads
                   lib/core/lente-host.mjs `openDeck` (written view) or Lente `pages` (pages view).
       done when — no tools/ script cuts a deck itself; each one's output is unchanged on the corpus,
                   except where the old cut was wrong, and that change is listed.
       evidence  — the scripts' outputs on examples/ before and after, diffed.
       verify    — tier 0 gates: dev tools, no product surface.
```
