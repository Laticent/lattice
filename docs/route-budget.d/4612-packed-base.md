studio: +342
playground: +385
home: +21

The preview picks the packed base its deck needs (plain, or with pane twins), so it carries the check that asks whether a
deck may hold panes (`lib/core/pane-detect.js`) and the reserved names of the two bases. It also carries the two fallbacks
that keep a slide drawing when a tab goes offline or outlives a deploy (`live-panes.ts`, and the stand-in in
`theme-fetch.ts`). Given back first: the Studio's ready-sheet module (`preview-sheet.ts`, 426 bytes) and the sheet hash are
gone. Measured by CI against main f2068706. No ceiling is raised.
