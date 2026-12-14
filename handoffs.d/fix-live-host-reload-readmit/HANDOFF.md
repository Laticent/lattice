---
title: 🔴 Live · host reload re-admit + heir badge
owner: John Luke Picard · session_01DPMMjGHPXmTHFBQ9sPMrQY
branch: fix/live-host-reload-readmit
pr: 4179
role: worker
desk: none
tags: []
line: fix-live-host-reload-readmit
state: working
checkpoint: 25% (picard)
updated: 2026-12-14T02:13:38Z
budget: 0 agent runs (Opus)
goal: a host that reloads keeps every guest it admitted and its heir (followups.d/3581-p1-live-host-reload-readmit.md)
waits_on: none
unblocks: retiring the follow-up note
---

## Where it stands
#4179 is open with the fix, the tests and the changeset. Root cause: the host sealed an admission on saveHostSoon's 1 s
debounce, and pagehide writes only the last sealed save, so a reload in that second resumed from the start save
(tokens [], top 0). Now any change to `reloadKey` (tokens, term, chain, issued) seals at once. Not a 12-12 regression
(#4035/#4055 do not touch live-controller.ts). Failing arm and repeat-under-load evidence are in the PR body.

## Open questions
- Follow-up note: #4177 (Storage A, fix/live-relays) adds it. Asked Storage A to drop it; if #4177 lands first, retire it here.

## Next steps, in order
1. **P1 · Drive #4179 to a VERY HIGH card**
   - why: the owner merges on the card
   - where: fix/live-host-reload-readmit
   - done when: CI green, the live e2e set green on all 10 projects, a checker graded, card posted, `card ready #4179 <sha>` sent to @parent
   - evidence: .scratch/ e2e log of the 10-project run; PR body table
   - verify: gh api repos/laticent/lattice/pulls/4179

## Gotchas met
- Playwright's page.on('console') survives a reload: logs after a reload come from the new page.
- The bug shows only when the reload lands inside 1 s of the admission; the dev server's slower path hid it in one run.

## Do not
- Push to a branch another session holds (HARD RULE #31).
