---
origin: 4458
priority: P2
recorded: 2026-12-22
area: website
severity: low
swimlane: engineering/decisions/2026-12-21-refactor-4277-plan.md
deferred: off-path — #4458 moved Present's place state; the rail tap is the slide rail's, which it did not touch
source: https://github.com/Laticent/lattice/pull/4458#issuecomment-7930814813
---

# Rail clicks on an iPad sometimes select nothing on the iOS Simulator

```text
  P2 · iPad rail clicks missed on the iOS Simulator
       why now   — The present-lifecycle probe (#4458, docs/scripts/ios-safari/present-lifecycle-probe.js)
                   clicks a rail thumbnail, then waits for the rail to mark it `aria-current="true"`. On
                   run 50916566447 (iPad Pro 13-inch, Mobile Safari 26.5) the first pick missed twice and
                   the pick after Present closed missed once; the probe retries three times, so it passed.
                   Present's own WebDriver element click never fired on either device either, so this may
                   be safaridriver's element click on the simulator, not the Studio. If a real touch also
                   misses, a person tapping the rail on an iPad loses taps.
       where     — docs/scripts/ios-safari/run.mjs runPresentLifecycleProbe `pickRail`;
                   docs/src/components/studio/SlideRail.tsx (the rail's buttons).
       done when — the probe picks the rail by a WebDriver touch tap at the thumbnail's middle (the
                   keepalive probe's guard against a long press), not an element click, and either every
                   tap selects on the first try, or a missed touch is reproduced and fixed in SlideRail.
       evidence  — a platform-suites run of ios-safari-present-lifecycle-ipad whose log shows each rail
                   tap's tries.
       verify    — tier 1: the iOS Simulator suite run.
```
