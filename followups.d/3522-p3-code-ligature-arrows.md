---
origin: 3522
priority: P3
recorded: 2026-12-01
area: website
deferred: off-path — it changes every code block on the site and owes its own visual review at three widths
severity: low
swimlane: engineering/development.md
source: https://github.com/Laticent/lattice/issues/3522
---

# The docs site's code font draws a directive's `<!--` and `-->` as arrows

```text
  P3 · [no ticket] turn off programming ligatures in the docs site's code blocks
       what      — every authoring skeleton on lattice.style shows `<!-- @meta{layout=X} -->`
                   as `←!— @meta{layout=X} —→`: the monospace face's ligatures join `<!-`
                   and `->` into arrows. Seen at 1440, 820 and 390, light and dark, on the
                   split-panel, gantt and cards-grid pages (Discovery Desk screenshots).
       harm      — a reader who copies a skeleton by eye or by OCR types an arrow, not the
                   directive. The copy button and the HTML text are correct, so agents that
                   read the HTML are not affected.
       fix       — `font-variant-ligatures: none` on code and pre in the docs site's CSS,
                   with screenshots at 1440, 820 and 390. Not done on PR #3522's slice: it
                   changes every code block on the site and owes its own visual review.
       also seen — the Studio's Compose editor does the same, on the FIRST screen a new user
                   sees: the Welcome deck's slide 2 fences `<!-- @meta{bar} -->` and Compose
                   shows `←!— @meta{bar} —→` (#3893, first-load.light.png). That raises the
                   cost: it is the one directive the deck teaches by example.
       done when — `<!-- @meta{layout=split-panel} -->` in the split-panel skeleton reads as
                   typed, with no arrow glyph, in screenshots at 1440, 820 and 390.
```
