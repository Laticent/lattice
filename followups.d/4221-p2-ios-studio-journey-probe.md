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

# A Studio journey probe for the iOS Simulator: open, type, reload, delete, PDF

The weekly device pass (`devices-weekly.yml`) covers journeys 3, 5, 7 and 9 on iPhone Safari with
existing probes, and journeys 1, 2 and 8 in Windows Edge. No iOS probe yet opens the Studio, types,
reloads and checks the text survived (J1, J2), deletes or switches decks (J4), or exports a PDF (J8).
Those are the journeys a Safari user loses work on, and iOS Safari evicts storage on its own rules.

```text
  P2 · [followups.d/4221-p2-ios-studio-journey-probe.md] iOS Studio journey probe
       why now   — the device pass skips the journeys that lose work on the one engine CI never runs
       where     — docs/scripts/ios-safari/ (a new PROBE=journeys, run.mjs drives reloads between
                   steps); a new registry row; add it to SUITES in devices-weekly.yml
       done when — the weekly pass runs J1, J2, J4 and J8 on iPhone Safari and fails at the
                   right journey when text is wiped (failing arm shown)
       evidence  — a green weekly run and the failing-arm run
```
