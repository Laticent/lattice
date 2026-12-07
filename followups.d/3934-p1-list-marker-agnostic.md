---
origin: 3934
priority: P1
recorded: 2026-12-07
area: engine
severity: high
swimlane: lib/components/inventory/list/list.docs.md
deferred: blocked — the owner's pick on the list-agnostic design model (R1 or R2), asked through the command center on 2026-12-07
source: https://github.com/Laticent/lattice/pull/3934
---

# `list principles` draws its counter whether the list is written `-` or `1.`

```text
  P1 · the owner (2026-12-07, 02:44Z): a component's look must not depend on `-` vs `1.` unless the type is a designed look
       why now   — `principles roman` over a `-` list draws a dot in a gutter widened for `VIII`: the owner's
                   report. #3934 stops the gallery and Reshape writing the wrong CLASS, but Reshape on a `-`
                   list still writes `principles roman` over `-`, which draws dots.
       where     — lib/components/inventory/list/list.styles.css:207 (the `ol[data-ordered="false"]` dot rule),
                   lib/core/list-contract.js (list principles `markers:["ol"]`), list.manifest.json variantSlots
                   marker. R2 also removes the base/takeaway ol-only counter rules (:80, :114-128, :148, :167,
                   :170, :230, :241, :266).
       done when — principles (with lettered/roman) draws its counter for `-` and `1.`; `bullet` draws the dot;
                   under R2 plain and takeaway lists show no counter for either marker.
       evidence  — dark and light renders of a demo deck signed off by the owner (exported bytes change);
                   `bench:css` byte delta (rules only removed; the 🎨 CSS Desk OK'd both options).
       verify    — tier 1 checker; style-loader-gate on a deck with a `1.` base or takeaway list (CSS Desk's ask).
```
