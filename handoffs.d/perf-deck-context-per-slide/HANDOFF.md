---
title: ⏱️ Typing speed S4 · cache the preview's whole-deck checks per slide
owner: John Luke Picard · session_01DPMMjFif3DJxFBcyvh8LPM
branch: perf/deck-context-per-slide
pr: 4466
role: worker
desk: none
tags:
  - line:typing-latency
  - pr:4466
line: typing-latency
state: working
updated: 2026-12-22T06:00:06Z
budget: 1 agent run (Opus, one checker)
goal: the preview's deck-context checks re-read only the slide a key changed (typing-latency S4)
waits_on: none
unblocks: none
---

## Where it stands
f364248 is the change and its tests, pushed, draft PR #4466. Profiled census A/B (this sandbox, about 2-4x slower than the census doc's): render bridge 42 -> 22 ms at 300 slides, 104 -> 75 ms at 1,000; needsDeckContext 23 -> 7.5 ms at 300. WebKit renderer 34 -> 26 ms at 300. Exports byte-identical. The checker reviewed the diff and found no correctness bug. Logs: .scratch/ab-*.log (not in git).

## Open questions
None.

## Next steps, in order
1. **P1 · Performance table on PR #4466, mark it ready, drive CI green**
   - why: the census before/after is the brief's proof (#19)
   - where: PR #4466 body §Performance
   - done when: CI green on the head
   - evidence: .scratch/ab-*.log numbers in the body
   - verify: gh api check-runs on the head
2. **P1 · Card: checker grades (same checker), handoff close, npm run card, send `card ready #4466 <sha>`**
   - why: HARD RULE #28
   - where: PR #4466
   - done when: card posted and the command center told
   - evidence: the card comment
   - verify: npm run queue:precheck exits 0

## Gotchas met
- A commit touching lib/ runs the full unit suite in pre-commit (~20 min): never run a census during a commit.
- Census needs WebKit 2388 for docs' Playwright 1.65: `cd docs && node node_modules/playwright/cli.js install webkit`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
