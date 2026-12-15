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
updated: 2026-12-15T06:07:33Z
budget: 6 agent runs (Opus)
goal: a weekly Safari + Edge pass on core journeys J1-J5, J7-J9
waits_on: PR 4250, the two-tab fix, for a green iPhone run
unblocks: none
---

## Where it stands
#4232 open; card LOW pending round 1. iPhone journeys on a real simulator: J1, J4, J7 green; two findings sent to the command center as blockers: two-tab saved text lost on reload (fix #4250), and PDF export from the editor pane sometimes says "Nothing to export yet". Edge on windows-2025: live half green; the @journey half 26/27 (run 49463839974), the one red a phone-only spec now skipped as desktop skips it. iPhone at 442b03c0 (run 49467984205): J1, J4, J7 green; J8 red on the #4251 PDF bug again; the runner runs every stage past a red one, and the PDF wait ends on the Studio's failure notice (run 49471234539 hit the 30-min cap). Device runs against #4250 and #4251 wait for their merges.

## Open questions
- Can #4232 merge while the iPhone journeys suite is red on the two-tab bug, before #4250 lands? The owner's call.

## Next steps, in order
1. **P1 · Rerun the iPhone probe on #4250's branch**
   - why: proves the two-tab fix on a device
   - where: dispatch ios-safari-journeys-iphone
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
