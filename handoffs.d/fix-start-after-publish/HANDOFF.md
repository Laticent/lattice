---
title: 🚀 Stuck after a publish, offline backup, iPad failures (#4651,
owner: James Tiberius Kirk · session_015KSkL87vf7NBUuWPJHAHgC
branch: fix/start-after-publish
pr: 4754
role: worker
desk: none
tags: []
line: start-after-publish
state: working
updated: 2026-12-29T04:28:52Z
budget: 1 agent run (Opus)
goal: the Studio starts by itself right after a publish
waits_on: none
unblocks: the 1.0.0 gate (#3449)
---

## Where it stands
Code is done and reviewed; the spec passes in three browsers on both builds.

## Open questions
None.

## Next steps, in order
1. **P1 · iPhone Simulator run**
   - why: the card needs it for a phone claim
   - where: `docs/scripts/ios-safari/`
   - done when: `PROBE=start-late` passes there
   - evidence: the harness reply on the PR
   - verify: ask the command center for the Mac first
2. **P1 · Card**
   - why: the owner merges from the card
   - where: PR 4754
   - done when: the checker graded and CI is green
   - evidence: the card on the PR
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
WebKit private browsing keeps no script between pages, so the kept-copy claim is tested with an on-disk profile.

## Do not
- Push to a branch another session holds (HARD RULE #31).
