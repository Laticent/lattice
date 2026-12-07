---
origin: 3937
priority: P3
recorded: 2026-12-07
area: engine
severity: low
swimlane: engineering/decisions/2026-12-07-categorical-solid-fill.md
source: https://github.com/Laticent/lattice/pull/3937
deferred: off-path — a finish gradient (the CSS Desk's lane), not the solid fills #3937 fixes
---

# The `spectrum-duo` partner reads the bare categorical mark, which is a pale tint on dark

```text
  P3 · [no ticket] decide whether --tag-bg (spectrum-duo's partner) should read the chart solid
       why now   — #3937 moved every solid categorical fill off `--cat-N-edge`, because that stroke tier is
                   a pale tint on a dark canvas (mean OKLCH C 0.034) and bands filled from it washed out.
                   The base default `--tag-bg: var(--cat-2-edge)` (lib/base/base.tokens.css) has the same
                   shape, but its only consumer is the `spectrum-duo` finish (lib/base/base.variants.css),
                   an accent-to-partner gradient, not a band. The new gate
                   (test/unit/palette/cat-solid-fill.test.js) names it as its one exception.
       where     — lib/base/base.tokens.css `--tag-bg`; lib/base/base.variants.css `spectrum-duo`.
       repro     — any deck with `spectrum-duo`, rendered light and dark in cuoio and laguna; compare the
                   partner end of the gradient on dark with the light one.
       done when — the partner is the chart solid `--cat-2` if dark reads washed, or the exception's reason is
                   confirmed in the gate; either way the gate's NOT_A_SOLID_FILL line is kept or deleted.
       evidence  — the spectrum-duo slide, before and after, light and dark.
       verify    — tier 1 checker.
```
