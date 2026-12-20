---
origin: 4376
priority: P3
recorded: 2026-12-19
area: website
severity: low
swimlane: engineering/development/docs-site.md
deferred: off-path — the reference page's markdown tables are site-wide styling, not the agenda rail; #4376 only edited two rows
source: https://github.com/Laticent/lattice/pull/4376
---

# The Switches reference page's tables run off a 390px screen

At 390px wide, `/reference/switches/` squeezes its four-column tables until the notes column wraps a word per line,
and the Chrome table's notes column runs past the right edge (cut off mid-word: "Appe", "logo"). Seen in #4376's
390px screenshot, on rows that PR did not touch. Markdown tables on the docs site need the house overflow wrapper or a
stacked layout on phones.

done when — `/reference/switches/` at 390px shows every column without sideways scroll or clipping, light and dark,
and the docs-site screenshot check at 1440, 820 and 390 is clean.
