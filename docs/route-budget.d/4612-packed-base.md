studio: +880
playground: +490
home: +60

The preview picks the packed base its deck needs (plain, or with pane twins), so it carries the check that asks whether a
deck may hold panes (`lib/core/pane-detect.js`) and the reserved names of the two bases. It also carries the two fallbacks
that keep a slide drawing when a tab goes offline or outlives a deploy (`live-panes.ts`, and the pane base made from the
plain one in `theme-fetch.ts`). Given back first: the Studio's ready-sheet module (`preview-sheet.ts`, 426 bytes) and the sheet hash are
gone.

The rest pays for memory: every shipped palette keeps the address of its parsed sheet, so opening it again does not add
another copy, and a deck without panes moves to the smaller base from the second palette on. In Firefox that holds a tab at
about 340 MB after 40 palette changes, where main reaches 630.

CI measured +823, +441 and +36 against main 2e0ddf34. The same lines compress to a different size beside main's newer ones, so
each line above leaves about 50 bytes. No ceiling is raised.
