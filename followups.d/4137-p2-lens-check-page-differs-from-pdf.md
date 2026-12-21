---
origin: 4137
priority: P2
recorded: 2026-12-21
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-11-lente-deck-state-machine.md §12
source: https://github.com/Laticent/lattice/pull/4137
deferred: off-path — found while building the demo deck for approving a lens with its style differences; the check's page is #4137's and this PR keeps its comparison unchanged
---

# The #2053 check compares in a page laid out like the HTML export, and a PDF lays slides out differently

```text
  P2 · lib/export/lens-guard.js (and now lib/core/lens-drift.mjs readSections): one page, every section a sibling
       why now   — the check reads each kept slide in a page where every top-level section is a sibling under
                   `#deck`, as the HTML export lays them out. A deck rule `section:nth-of-type(5) ul::after
                   { content: "…" }` draws its mark on slide 5 in the HTML export (measured in Chromium:
                   computed `::after` content set) but not in the PDF of the same deck (`npm run look`, page 5
                   has no mark). So for a PDF the check can refuse a difference the PDF does not have (fail
                   closed, harmless), and could miss one only a PDF has.
       repro     — examples/lens-style-differences.md: `lattice deck.md x.html` vs `lattice deck.md x.pdf`,
                   slide 5
       where     — lib/export/lens-guard.js `pageHtml`; the PDF path in lattice.js (how each page is printed)
       done when — the check reads slides the way the output format lays them out (or the note says which
                   formats it vouches for), with a test on the repro in HTML and PDF
```
