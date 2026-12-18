---
title: 🧪 iOS 4K re-import stall
owner: James Tiberius Kirk · session_015KSkL4upoKG32AzMUrf642
branch: fix/ios-reimport-held-photos
pr: 4314
role: worker
desk: none
tags:
  - line:flake
  - area:studio
line: ios-reimport-stall
state: working
checkpoint: 25% (kirk)
updated: 2026-12-18T14:20:42Z
budget: 0 agent runs (Opus)
goal: the 4K re-import finishes on iPhone, fixed at the root
waits_on: "#4296 on main"
unblocks: a fully green present-memory suite
---

## Where it stands
- present-memory arm 1 (4K re-import into a profile holding its photos) stalls on the iPhone sim only, 3/3; it
  predates #4296. Off-device repro failed twice (Linux WebKit with IndexedDB, then with OPFS).
- #4314 adds `<html data-deck-import-stages>`; the probe's import timeout prints it (a488722; checked by a forced
  timeout in Linux WebKit). #4296 is on main (9f2fa75). The approved device job is next.

## Open questions
None.

## Owner answers
- 2026-12-18, event 7ff52165-8af3-42f7-b5eb-844814f4b608 (relayed by the 🧪 Flake Desk): "Yes, one job (Recommended)". One present-memory macOS job on #4314, after #4296 merges. Another needs the owner again.

## Next steps, in order
1. **P1 · Stage printout in the probe**
   - why: the timeout must print the stages
   - where: present-memory-probe.js, after #4296
   - done when: one line prints the stages
   - evidence: a forced timeout prints them
   - verify: Linux WebKit wrong-title run
2. **P2 · The approved device job**
   - why: names the step arm 1 stops at
   - where: present-memory suite on #4314
   - done when: the stopping stage is read
   - evidence: the suite run's log
   - verify: the Flake Desk has the step

## Gotchas met
- Playwright's default WebKit refuses OPFS; a persistent profile gets it.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Start a second macOS job without the owner's word.
