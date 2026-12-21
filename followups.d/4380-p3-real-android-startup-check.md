---
origin: 4380
priority: P3
recorded: 2026-12-21
area: website
severity: medium
swimlane: engineering/decisions/2026-12-19-studio-lighthouse.md
deferred: off-path — the owner merged #4380 at HIGH with a devices desk follow-up (command center event 815f7d33); only a real Android phone can check its startup claims
source: https://github.com/Laticent/lattice/pull/4380
---

# Check #4380's Studio startup claims on a real Android phone

```text
  P3 · devices desk: a real-Android cold load, base against #4380, first slide and first Next slide
       why now   — #4380 took the 256 KB lint core off the Studio's boot path. Its speed claims rest only on
                   emulation: sandbox Chromium at 4x CPU and 6 Mbit (perf:startup, 30 runs: first slide clear
                   5.58 s on base against 5.04 s on head; blocking 2,635 against 2,088 ms), and an unthrottled
                   Android 14 emulator (Chrome 113, run 50711151740, 8 runs each) that resolved no difference
                   and leaned the other way: first slide clear 6,185 against 6,398 ms (p 0.36), workspace
                   6,771 against 6,918 ms (p 0.55), first Next slide 279 against 364 ms (p 0.41). The first
                   Next slide also leaned head slower on the sandbox (+20 ms), cause open (#4380's card).
       where     — /studio/ on a real Android phone in Chrome, cold (site data cleared), welcome deck.
                   Compare main from before #4380 (24d87f15) with main after it (14a0db1).
       done when — an alternated A/B, at least 10 cold loads each, gives the median and spread of first slide
                   clear and of the first Next slide press; a head slower result on either reopens #4380's
                   claim (its card falls to MEDIUM or below).
       evidence  — the phone model, Chrome version and the timings, from docs/scripts/startup-probe.mjs's
                   marks (remote debugging) or a screen recording timed frame by frame.
       verify    — tier 1 checker; a device result, so the surface is named per HARD RULE #23.
```
