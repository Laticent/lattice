---
title: markdown-it 14.3.4 port
owner: James Tiberius Kirk · session_015KSkL5xK95yxfTgpxb2N1w
branch: deps/markdown-it-14.3.4
pr: 4353
role: worker
desk: none
tags: []
line: markdown-it-14-3-4
state: handed off
reason: usage
updated: 2026-12-19T13:49:25Z
budget: 1 agent run (Opus)
goal: markdown-it 14.3.4 everywhere, its parse changes ported
waits_on: none
unblocks: Dependabot PR 4346
---

## Where it stands
Head 838490d is CI green. Checker grade HIGH, limited only by e2e browser rows. Chromium e2e ran in full (2,943 passed; 7 failures, none from this PR, all owned). WebKit and Gecko shard 1/2 done (911 passed; 2 failures: undo-switch-race fixed on main by 4361, library-deck-import a load flake). Shard 2/2 stopped at the 95% usage stop after 117 passes. Full state: PR 4353 comment 7868004221.

## Open questions
None.

## Next steps, in order
1. **P1 · Run WebKit and Gecko shard 2/2**
   - why: the last e2e row the grade waits on
   - where: docs/, playwright --shard=2/2
   - done when: every failure classified
   - evidence: the shard log
   - verify: alone and on main's code
2. **P1 · Grade, card, close the handoff**
   - why: the merge ask needs a graded card
   - where: checker a5eb4301756a062f2, PR 4353
   - done when: card posted, card ready sent
   - evidence: the card comment
   - verify: npm run card exits 0
3. **P2 · Tell the deps desk**
   - why: PR 4346 needs a fresh head after merge
   - where: session_015KSkL47VF3VUBRSeaaFEaF
   - done when: the desk has the line
   - evidence: the message
   - verify: the desk replies

## Gotchas met
- Close this handoff folder again before the merge ask.
- A background command stops at 2 h: shard the e2e runs.
- segno-languages-lib:build can fail silently under -s.

## Do not
- Merge main in for drift (HARD RULE #16); use a temporary local merge to check fixes on main.
- Push to Dependabot's branch for PR 4346.
