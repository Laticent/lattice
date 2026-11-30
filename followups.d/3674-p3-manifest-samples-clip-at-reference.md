---
origin: 3674
priority: P3
recorded: 2026-11-30
area: engine
severity: high
swimlane: tools/conformance-render.js
deferred: off-path — 17 components' samples or CSS; the matrix (#3674) only reports them
---

# 24 manifest samples fail at the reference profile, and lint says nothing

why now   — the first full reference run of the component matrix (#3674, `node
            tools/conformance-render.js --profiles --profile=reference --repeat=3`, indaco,
            defaults) failed 27 of 1,360 cells, stable on 3 runs and under CPU load. Each one is the
            manifest's own `sample` under one declared variant. The engine stamps "Content clipped"
            and no lint rule announces the loss (`silent-clip`).
            @wide: authority-chain branching and pyramid, citation-card split, kpi compliance,
            list-steps ghost and vertical, obligation-matrix asymmetric, pricing two, q-and-a solo
            and tab, redline three-col, split-panel metric and steps, state-chart inline (type
            floor), statute-stack preemption, team-profile bio, lead and sides.
            @square: roadmap swimlane, split-panel pullquote, state-chart inline. @tall: actors,
            collage bleed. @strip: logo-wall dense (type floor). map grouped crashes at square,
            tall and strip (with the flake desk). (Corrected 2026-11-30: a runner bug read cells
            after a panes cell as their neighbour at square, tall and strip; 0bc3c82a fixed it.)
where     — each component's manifest `sample` (often a sample written for the base form that a
            variant cannot hold, e.g. q-and-a solo gets four pairs) or its variant CSS.
done when — per cell, either the sample fits the variant, or the variant's CSS holds the sample, or
            lint names the loss; then the reference run shows 0 fails.
evidence  — `.scratch` logs in session_01DPMMjHD57PYwdcRNnN393q; rerun the command above.
verify    — `node tools/conformance-render.js --profiles --profile=reference` reports `fail 0`.
