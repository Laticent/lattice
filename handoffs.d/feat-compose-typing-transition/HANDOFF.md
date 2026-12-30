---
title: ⚡ Perf 3 · Compose typing off the urgent path
owner: James Tiberius Kirk · session_015KSkL4L52oAwwRWAnNXXfx
branch: feat/compose-typing-transition
pr: 4604
role: worker
desk: none
tags: []
line: perf-compose-typing
state: working
checkpoint: 25% (kirk)
updated: 2026-12-30T10:14:28Z
budget: 2 agent runs (Opus)
goal: a letter typed in Compose shows at once, and nothing typed is lost
waits_on: "#4782 to merge"
unblocks: none
---

## Where it stands
The branch has main merged in up to d4a8e21d. Two tests are new: a deck switch and a tab close right after a letter in Compose. #4601 made typing slow on main, and #4782 fixes that, so this PR's gain must be measured again on top of #4782. The timings in the PR body and the note (`engineering/decisions/2026-12-27-compose-typing-transition.md`) are older than both and are not proof any more. Step two (the deck text out of the shell's render) is still not built (issue 4591).

## Open questions
None.

## Next steps, in order
1. **P1 · Measure the gain again once #4782 has merged**
   - why: if the gain is gone on today's main, the advice is to close this PR
   - where: this branch, with main merged in
   - done when: Compose is timed against main on 40 and 120 slides in three browsers, and at phone size
   - evidence: the table in the PR body
   - verify: no letter lost, doubled or out of order, with Undo, an input method, a deck switch and a tab close
2. **P2 · Grade and card**
   - why: the owner merges from the card
   - where: the PR
   - done when: checker, iPhone Simulator run with real taps, this folder closed, PR out of draft, card posted
   - evidence: the card
   - verify: `npm run queue:precheck`

## Gotchas met
- One reading to check: Firefox, 120 slides, 24 against 40 ms in one early round.

## Do not
- Push to a branch another session holds (HARD RULE #31).
