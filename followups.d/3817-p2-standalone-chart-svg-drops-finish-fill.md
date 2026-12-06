---
origin: 3817
priority: P2
recorded: 2026-12-05
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-05-css-architecture.md
source: https://github.com/Laticent/lattice/pull/3817
deferred: off-path — this PR trims the plain .html's stylesheet and never touches chart paint; the fix changes exported chart SVG, which needs its own render sign-off, and slice S4 rewrites the same paint path
---

# The standalone chart SVG export drops the chart finish's fill

```text
  P2 · [no ticket] a pie exported on its own loses its etch finish fill, keeping only the etch edge
       why now   — found by the css-architecture red-team (PR 3817), reproduced on main: a one-slide
                   `chart-finish: etch` pie deck through `node tools/export-chart-svg.js` gives wedges
                   whose style ends `…;stroke-width:2.6px;…;fill:url(#pie-wedge-1-1)`. The kernel's
                   original inline style is appended after the resolved finish paint
                   (lib/plugins/chart-family/shared/standalone-svg.js:648-653), so it wins: default
                   solids with etch's edge width, a mix no slide shows.
       where     — standalone-svg.js (flatten order; collectTokens resolves at the svg's parent,
                   :246-255, :365); callers tools/export-chart-svg.js,
                   docs/src/components/studio/export/deck-export.js, docs/src/lib/anima/chart-hydrate.ts.
       done when — the exported SVG of every finish matches the slide's paint mark for mark. Slice S4
                   of the css-architecture line removes the inline paint from the kernels and fixes this
                   on its path; if S4 does not land, fix the flatten order alone.
       evidence  — exported pie and bar under pigment, tone and etch, before and after, beside the slide.
       verify    — tier 1 checker.
```
