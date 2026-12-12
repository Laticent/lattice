---
origin: 4053
priority: P3
recorded: 2026-12-12
area: imagery
severity: low
swimlane: engineering/decisions/2026-12-09-image-callouts.md
deferred: off-path — present on main before PR #4053, which is already large; lane choice is a separate change
source: https://github.com/Laticent/lattice/pull/4053
---

# Callouts on both sides of a gallery picture fall back to pins instead of taking a lane each

A gallery picture with one callout near its left edge (`for=B2`) and one near its right (`for=F3`), `style=leader`,
places as `pin` with both labels in a key, on main (5cde88e75) and on PR #4053 alike, in the CLI and the Studio.
There is room beside the picture on both sides, so each label could take the lane nearest its mark.

Reproduce with this deck: `<!-- @meta{image, class=gallery} -->`, `![…](sample:photo-square.jpg)`,
`` `@callout{[{Facilities, for=B2}, {Moonrise, for=F3}], style=leader}` ``; render with `node lattice.js`.

Start from `leaders()` in `docs/src/lib/cartiglio/layout.ts` (`laneOf`, the long-leader rule) and the lanes the placer
offers in `lib/transformers/picture-callouts-place.js` (`leftW >= widest`).

done when — such a slide draws leaders to both lanes, with a test that fails before the fix.
