---
origin: 4221
priority: P2
recorded: 2026-12-14
area: website
severity: medium
swimlane: .github/workflows/devices-weekly.yml
source: https://github.com/Laticent/lattice/pull/4221
deferred: large — a new WebDriver probe with reloads between steps, its own registry row and failing arm, too large to fold into PR4
---

# Close the device pass's journey gaps: an iOS Studio journey probe, and Edge beyond the live subset

The weekly device pass (`devices-weekly.yml`) was asked to cover journeys 1-5 and 7-9 on iPhone Safari
and Windows Edge. Today it covers J1, J2 and J8 in Edge (the live subset), and J3 and J9 on iPhone,
plus two nearby iPhone checks (chat storage across a reload, the photo check). Not covered: J4 anywhere;
J5 and J7 as written; J1, J2 and J8 on iPhone; J3, J5, J7 and J9 in Edge. The workflow header lists it.

```text
  P2 · [followups.d/4221-p2-ios-studio-journey-probe.md] iOS Studio journey probe
       why now   — the device pass skips the journeys that lose work on the one engine CI never runs
       where     — docs/scripts/ios-safari/ (a new PROBE=journeys, run.mjs drives reloads between
                   steps); a new registry row; add it to SUITES in devices-weekly.yml
       done when — the weekly pass runs J1-J5 and J7-J9 on iPhone Safari and in Edge (the Edge half can
                   reuse the merge-queue journey specs, tagged @journey-<n>), each with a failing arm
       evidence  — a green weekly run and the failing-arm run
```
