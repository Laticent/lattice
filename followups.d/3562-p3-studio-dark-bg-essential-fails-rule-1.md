---
origin: 3562
priority: P3
recorded: 2026-12-04
area: theming
severity: low
deferred: off-path — the Studio's essentials form and when Foundry shows findings; #3562 adds the contrast rule, not the form
swimlane: engineering/decisions/2026-11-27-token-system-1-0.md
source: https://github.com/Laticent/lattice/pull/3562
---

# The Studio can derive a palette that fails THEME 1.0's Rule 1 and shows nothing

```text
  P3 · [no ticket] warn or refuse when a Studio theme's essentials fail the §4.3 contrast rules
       why now   — #3562's red-team fuzzed the theme generator: 60 of 64 random dark `bg`
                   essentials derive a light face whose category solids fail contrast-strong.
                   validateEssentials accepts any hex, and Foundry runs the gate only on a
                   hand-edited theme (Foundry.tsx ~443), so the author never sees it. Measured
                   in node, not seen in the Studio.
       where     — lib/palette/derive.js validateEssentials; docs/src/components/studio/Foundry.tsx.
       done when — a derived theme that fails §4.3 shows its findings before Save, or the form
                   refuses a dark bg essential with a plain reason.
       evidence  — a Studio screenshot of the warning on a dark-bg essential.
       verify    — tier 1 checker.
```
