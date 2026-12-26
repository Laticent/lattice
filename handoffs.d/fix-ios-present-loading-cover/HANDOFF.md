---
title: "🧪 iOS present-lifecycle: Present won't open"
owner: John Luke Picard · session_01DPMMjGF7Nbzz8uEYeLMkdf
branch: fix/ios-present-loading-cover
pr: 4559
role: worker
desk: none
tags: []
line: fix-ios-present-loading-cover
state: working
updated: 2026-12-26T16:23:14Z
budget: 0 agent runs (Opus)
goal: "ios-safari-present-lifecycle-iphone green: the probes wait through Present's loading cover instead of tapping it (which cancels the open)"
waits_on: platform-suites run 51973124407 (3 macOS jobs on 670b114)
unblocks: none
---

## Where it stands
Cause found and fixed in the probes (no product change): the retry touch landed on StudioShell's "Cancel opening Present" Suspense cover. Linux repro: failing arm on main, green on the fix, never-clears arm returns at 151 s. Draft PR #4559 is open. macOS run 51973124407 is dispatched (lifecycle iPhone + iPad, keepalive).

## Open questions
None.

## Next steps, in order
1. **P1 · read run 51973124407, then the card**
   - why: the suite is the #34 proof
   - where: PR #4559, docs/scripts/ios-safari/
   - done when: all 3 jobs green; checker code review + grade; 🚦 card posted; `card ready #4559 <sha>` to @parent
   - evidence: run 51973124407 artifacts (each step's detail says whether Present loaded under its cover)
   - verify: `gh api repos/Laticent/feybon/actions/runs/51973124407/jobs`

## Gotchas met
- The green baseline 50916566447 also passed only on its third press: the suite was always marginal.
- probe.selftest fill-stage "as-is" arm is red on main too (sent to the flake desk as a 🧱).

## Do not
- Push to a branch another session holds (HARD RULE #31).
