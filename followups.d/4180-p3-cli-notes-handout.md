---
origin: 4180
priority: P3
recorded: 2026-12-14
area: engine
severity: low
deferred: off-path — a new CLI feature on another surface; the owner asked for the Studio print and export
swimlane: engineering/decisions/2026-11-20-four-notes.md
source: https://github.com/Laticent/lattice/pull/4180
---

# The CLI has no handout with notes

```text
  P3 · [no ticket] a CLI handout that prints each slide with its @handout words
       why       — PR 4180 made the Studio's printed handout (Print drawer and the PDF
                   export's "Include handout notes") print @handout and only @handout,
                   on portrait pages, with text that flows. The CLI's `--print` makes
                   an ink-on-white PDF of the slides only; no CLI flag prints the
                   handout notes, so a terminal user cannot make the same handout.
       how       — share the Studio's handout kernel: layoutHandout / sheetLayout
                   (docs/src/components/studio/export/handout-layout.mjs) and the
                   writer (handout-pdf.mjs), moved into lib/core if the CLI needs
                   them there, and slideChannelRecord(...).handout for the words.
                   Never a second layout or a second notes reader (HARD RULE #1).
       done when — a CLI flag writes the same pages the Studio export writes for
                   examples/print-handout.md, and a test proves @note never prints.
```
