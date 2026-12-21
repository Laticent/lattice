---
origin: 4380
priority: P3
recorded: 2026-12-21
area: website
severity: high
swimlane: engineering/decisions/2026-12-19-studio-lighthouse.md
deferred: blocked — a real Android phone, outside the agent's reach (devices desk); the owner merged #4380 at HIGH with this follow-up (command center event 815f7d33)
source: https://github.com/Laticent/lattice/pull/4380
---

# Check #4380's Studio startup claims on a real Android phone

```text
  P3 · devices desk: a real-Android cold load, base against #4380, first slide and first Next slide
       why now   — #4380 took the 256 KB lint core off the Studio's boot path. Its speed claims rest only on
                   emulation. Sandbox Chromium at 4x CPU and 6 Mbit (perf:startup, cold, 30 runs each, base
                   f5000bd against #4380's pre-merge head): first slide clear 5.58 s against 5.04 s; long tasks
                   before ready 2,635 against 2,088 ms. An unthrottled Android 14 emulator (Chrome 113, run
                   50711151740, 8 runs each, main 24d87f15 against #4380's merged tree) resolved no difference
                   and leaned the other way: first slide clear 6,185 against 6,398 ms (p 0.36), workspace 6,771
                   against 6,918 ms (p 0.55), first Next slide 279 against 364 ms (p 0.41). The first Next
                   slide also leaned head slower on the sandbox (+20 ms): #4380's named caveat, cause open.
       where     — /studio/ on a real Android phone in Chrome, cold (site data cleared), welcome deck.
                   Compare #4380's squash 14a0db1 with its parent 635d35c4, so nothing else lands in between.
       done when — an alternated A/B, at least 10 cold loads each, gives the median and spread of first slide
                   clear and of the first Next slide press. Resolved means a permutation p < 0.05 on the
                   medians, or a 95% CI on the paired difference that excludes zero. Three outcomes: first
                   slide resolved slower reopens #4380's claim (its card falls to MEDIUM or below); resolved
                   faster or no slower confirms it; unresolved closes this item as "no regression resolved on
                   device". A resolved slower first Next slide opens a defect against the first-input path.
       evidence  — the phone model, Chrome version and the timings, from docs/scripts/startup-probe.mjs's
                   marks (remote debugging) or a screen recording timed frame by frame.
       verify    — tier 1 checker; a device result, so the surface is named per HARD RULE #23.
```
