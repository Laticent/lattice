---
origin: 3304
priority: P2
recorded: 2026-11-23
area: infra
severity: medium
swimlane: docs/scripts/ios-safari/run.mjs
deferred: blocked — both reds ran on a starved macOS runner, which #3523 measured and the owner ruled on (2026-11-25: the free runner stays the daily driver; the product side is #3525); neither has a cause in the app's code that a flake fix can reach
source: https://github.com/Laticent/lattice/pull/3304
---

# Two iOS Simulator reds met on #3304 ran on a starved runner

why now   — HARD RULE #33: a red test is fixed at its root by the session that meets it. #3304's raise met three
            reds, none in its own code. The 🧪 fix session of 2026-12-12 placed the first one elsewhere: its first-render
            stall is `3368-p1`'s, and its 19 px caret was #3368's probe race (the run's base, 29ca71b, predates #3368,
            and no run since repeats it). Two remain:
            - `ios-safari-present-memory` (run 45091849943 at 4c5f1165): the first arm's first navigation, to the
              home page, timed out in safaridriver (`POST /url 408`) before any Studio code ran. Safari took 312 s to
              launch in that job, the slowest of 106 iOS logs read from 2026-11-01 to 11-28 (median 65 s). The same
              job's 4K arm, run after it, passed. Passed at e8f11357, and 7 of 8 times on main since 11-20; the eighth
              (nightly 46014133862) is safaridriver not answering (`fetch failed`), the same starvation.
            - `ios-safari-present-keepalive` (run 45099445978 at e8f11357): Present never opened. An element click
              opened nothing (the page saw a touchstart), then a touch the page never saw, then a 1,897 ms hold,
              the long-press class `tap-guard.mjs` documents. Safari took 119 s to launch (above the 75th
              percentile). Passed 30 of 32 dispatches since 11-20, and 6 of 6 on main.
            #3523 recorded the free `macos-26` runner (3 cores, 7 GB) at load average 300 to 770 with about 124,000
            swap-outs while the simulator ran, and `macos-26-xlarge` at 0 swap-outs.
where     — the runner (the recorders, `3523-p1-ios-whole-run-recorders`), and the Studio's boot cost on a phone (#3525).
done when — the owner's runner or boot decision (#3523, #3525) lands, and each suite passes twice in a row on a
            dispatch.
evidence  — the two runs above; #3523's measured trial (runs 45603106340, 45603119162, 45603130701).
