---
origin: 4227
priority: P2
recorded: 2026-12-14
area: engine
severity: medium
deferred: off-path — a lib/core and lint-core change with its own checker (#25), outside this docs-only PR; it belongs with the Studio code PR on the same line of work
swimlane: design/editorial.md
source: https://github.com/Laticent/lattice/pull/4227
---

# A pane's `###` counts as the slide's title

```text
  P2 · [no ticket] make the title finder read only the slide's own `##` / `#`, never a pane heading
       why now   — the owner's model (2026-12-14, design/editorial.md §One title per slide, one
                   heading per pane): a slide has one title, its `##` (or `#`); each pane has a
                   heading. The code takes the slide's first heading at ANY level, panes included.
                   Reproduced by the #4227 checker: a `columns` slide with no `##` and panes
                   `### Cleared` / `### Pending` reads {"title":"Cleared"}, and title-missing
                   stays silent. A lone `#### Tiny` also counts as the slide's title.
       where     — lib/core/slide-title.mjs `slideTitles` / `headingText` (the outline reader,
                   lib/core/lente-host.mjs `unitOutline`); lib/authoring/slide-titles.js
                   `titleCensus` (`headingText(chunk)`). lib/core: needs its own checker (#25).
       done when — a pane slide with no `##` reports no slide title, title-missing warns on it
                   with the fill rule's offer, and a test proves the failing arm (#34).
```
