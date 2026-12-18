---
title: 📐 Requirements Follow-ups · R3
owner: James Tiberius Kirk · session_015KSkL3tyBX94tzDd9J6Fsj
branch: claude/trust-sidebar-group
pr: 4350
role: worker
desk: none
tags: []
line: trust-sidebar-group
state: working
updated: 2026-12-18T22:12:30Z
budget: 2 agent runs (Opus)
goal: "T1 of issue 4111: a Trust sidebar group whose Security, Accessibility and Support pages come from requirements.yml"
waits_on: none
unblocks: none
---

## Where it stands
Two commits pushed (0dcea548, 3001864e). PR #4350 is open. Unit tests (54 of 54), axe at 1440/820/390 in light and dark, the anchor check and screenshots all pass on the built site. The proof plan is reviewed, and one checker's code review is folded in. Next: CI green, then the 🚦 card.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive #4350 green and post the 🚦 card**
   - why: the last slice of the #4111 plan
   - where: claude/trust-sidebar-group
   - done when: CI green and the card on the PR
   - evidence: CI checks; the card
   - verify: `gh api repos/Laticent/lattice/commits/<sha>/check-runs`

## Gotchas met
- A push to a ready PR runs no CI: add the ci:run label once per head.
- A tools/build.js change makes pre-commit run about 12 minutes of affected tests (730 s here).

## Do not
- Push to a branch another session holds (HARD RULE #31).
