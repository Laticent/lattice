---
title: studio-watch · B
owner: John Luke Picard · session_01DPMMjGZiJmSMAL5RfixkNo
branch: claude/devices-weekly
pr: 4232
role: worker
desk: none
tags: []
line: studio-watch
state: working
updated: 2026-12-15T04:11:12Z
budget: 6 agent runs (Opus)
goal: a weekly Safari + Edge pass on core journeys J1-J5, J7-J9
waits_on: PR 4250, the two-tab fix, for a green iPhone run
unblocks: none
---

## Where it stands
#4232 open, card was LOW, round-1 raise in progress. iPhone journeys probe (docs/scripts/ios-safari/journeys-probe.js) green on Linux WebKit 3/3 with the failing arm; on a real iPhone simulator everything passes except two tabs: tab B's saved sentence is lost when tab A reloads (reported; fix in #4250). Edge suite: live half green on windows-2025; the @journey half (27 tests) is running after the Chromium install fix (b1aac23).

## Open questions
- Can #4232 merge while the iPhone journeys suite is red on the two-tab bug, before #4250 lands? The owner's call.

## Next steps, in order
1. **P1 · Rerun the iPhone probe on #4250's branch**
   - why: the command center asked; it proves the two-tab fix on a real device
   - where: platform-suites.yml dispatch, ref = #4250's branch, suites=ios-safari-journeys-iphone (needs the probe on that branch, or dispatch from #4232 after #4250 merges)
   - done when: the result and run link are posted on #4250
   - evidence: the run's step log
   - verify: gh api repos/laticent/lattice/actions/runs/<id>/jobs
2. **P1 · Regrade #4232 with the same checker, post the card, send card ready**
   - why: the merge ask
   - where: /tmp scratchpad card4.yml; checker a07bd91
   - done when: card on the PR and `card ready #4232 <sha>` sent
   - evidence: Edge @journey run, iPhone run, ev7 selftest files
   - verify: npm run card

## Gotchas met
- A push without the ci:run label runs no CI: re-add it after every push.
- knip reads workflow run: lines; keep `-c config` in npm scripts.
- WebDriver execute calls cap at 360 s: one call per probe stage.

## Do not
- Push to a branch another session holds (HARD RULE #31).
