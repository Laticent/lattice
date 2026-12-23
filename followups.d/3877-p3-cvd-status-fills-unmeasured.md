---
origin: 3877
priority: P3
recorded: 2026-12-06
area: engine
severity: medium
swimlane: spec/PALETTE-1.0.md §4.1
deferred: off-path — the owner made the rule MUST on #3877 (2026-12-06); measuring it is a new theme-gate check with its own cases
source: https://github.com/Laticent/lattice/pull/3877
---

# Nothing checks that a color-blind palette keeps its status fills apart

why now   — THEME §4.1 says a palette built for a color-vision deficiency MUST keep its status fills apart for
            that condition. The palette gate (`lib/palette/gate.js`, `CORE_CONTRAST_RULES`) measures contrast
            against the page, not how far apart the fills stay under a simulated deficiency, so an `a11y`
            palette can break the rule and still pass.
where     — `lib/palette/gate.js`; the manifest's `cvd` field names the condition to simulate.
done when — the gate simulates the palette's `cvd` condition, reports two status fills that fall too close, and a
            shared case in `spec/conformance/palette/` fails on a palette that breaks it.
