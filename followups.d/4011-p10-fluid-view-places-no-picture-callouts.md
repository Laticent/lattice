---
origin: 4011
priority: P10
recorded: 2026-12-11
area: imagery
severity: medium
swimlane: lib/transformers/picture-callouts-place.js
deferred: blocked — parked until after 1.0 by the owner (2026-12-18, event b43a518c, "Park until after 1.0"; engineering/decisions/2026-10-27-fluid-layout-library.md §8, kill criterion)
source: https://github.com/Laticent/lattice/pull/4011
---

# The `--fluid` viewer places no picture callouts: every panel measures 0×0

why now   — #4011's checker exported `examples/image-callouts.md` with `--fluid` and found 0 of 3 callout lists placed:
            every `section > .lattice-bg` panel measured 0×0 when the embedded placer ran, so `measure` abandoned each
            list (a box under 1px) and the labels stay hidden. A reader of a fluid export sees no callouts.
where     — The fluid viewer's slide layout (the `--fluid` path in lattice.js) and when it runs the page's
            `placeAll` (`pictureCalloutsScript`); the placer's box read is `panelGeometry` in
            `lib/transformers/picture-callouts-place.js`.
done when — A `--fluid` export of the demo deck shows every callout placed, at desktop and phone widths.
evidence  — The P4 checker's probe on #4011 (2026-12-11): "Every panel measures 0×0 and the callouts don't place either
            (0 of 3)".
verify    — An integration test like picture-callouts-replace.test.js over a `--fluid` export, at 1280 and 390 wide.
