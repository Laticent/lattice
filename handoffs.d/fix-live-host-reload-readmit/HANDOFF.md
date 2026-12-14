---
title: 🔴 Live · host reload re-admit + heir badge
owner: John Luke Picard · session_01DPMMjGHPXmTHFBQ9sPMrQY
branch: fix/live-host-reload-readmit
pr: 4179
role: worker
desk: none
tags: []
line: live-host-reload
state: working
checkpoint: 25% (picard)
updated: 2026-12-14T04:27:20Z
budget: 1 agent run (Opus)
goal: a reloaded host keeps its guests and heir
waits_on: PR 4173 (unit shard 4/4 hang-watcher) and the deck-outline flake (flake desk)
unblocks: none
---

## Where it stands
#4179 is open with the fix, the tests and the changeset. Root cause: the host sealed an admission on saveHostSoon's 1 s
debounce, and pagehide writes only the last sealed save, so a reload in that second resumed from the start save
(tokens [], top 0). Now any change to `reloadKey` (tokens, term, chain, issued) seals at once. Not a 12-12 regression
(#4035/#4055 do not touch live-controller.ts). tools/live-session-check.mjs passes end to end over the public relays on
this branch's build (.scratch/4179/live-check-2.log). Failing arm and repeat-under-load evidence are in the PR body.

## Open questions
None. #4177 merged; the follow-up note is retired here and §8 of 2026-12-11-studio-csp.md names #4179.

## Next steps, in order
1. **P1 · Drive #4179 to a VERY HIGH card**
   - why: the owner merges on the card
   - where: fix/live-host-reload-readmit
   - done when: CI and 10-project live e2e green; card posted
   - evidence: .scratch/ e2e log of the 10-project run; PR body table
   - verify: gh api repos/laticent/lattice/pulls/4179

## Gotchas met
- Playwright's page.on('console') survives a reload: logs after a reload come from the new page.
- The bug shows only when the reload lands inside 1 s of the admission; the dev server's slower path hid it in one run.

## Do not
- Push to a branch another session holds (HARD RULE #31).
