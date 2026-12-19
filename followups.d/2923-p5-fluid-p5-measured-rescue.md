---
origin: 2923
priority: P5
recorded: 2026-10-27
area: engine
severity: medium
swimlane: engineering/decisions/2026-10-27-fluid-layout-library.md §8 P5
deferred: blocked — parked until after 1.0 by the owner (2026-12-18, event b43a518c, "Park until after 1.0"; engineering/decisions/2026-10-27-fluid-layout-library.md §8, kill criterion)
---

# Fluid P5: the measured rescue on live surfaces (probe pass, hysteresis, frame budget)

why now   — it turns live clipped single-element pages into pages, the visible payoff of the hint model.
where     — engineering/decisions/2026-10-27-fluid-layout-library.md §8, row P5.
done when — one probe pass, asserted by the rig with a mutation arm; rescue hysteresis; p95 under 16 ms on the densest gallery slide at 4x throttle, or that surface ships structural-only; splitSlideInHalf reads the plan; the budget vs measured rescue gap is ratcheted; owner checked the rescue census.
evidence  — the rescue census and bench numbers.
verify    — npm run build:check; the gate named in the §8 row for P5.
