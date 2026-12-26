---
title: 🧪 Nightly 12-25 reds on main
owner: John Luke Picard · session_01DPMMjFcE6LGbpFhgkPqTmk
branch: fix/reading-view-diagram-link-new-tab
pr: 4553
role: worker
desk: none
tags:
  - origin:desk-flaky
  - claim:test:read-article-beacons-mermaid-new-tab
line: diagram-link-tab
state: working
updated: 2026-12-26T05:38:25Z
budget: 1 agent run (Opus checker)
goal: Reading view opens diagram links in a new tab
waits_on: none
unblocks: none
---

## Where it stands
PR #4553 (draft). Checker round 1 applied (befbda945): every click kind, phone tap, export bytes checked. Next: mark ready for ci, checker grades, card.

## Open questions
None.

## Next steps, in order
1. **P1 · Checker review, CI, card**
   - why: HARD RULE #28
   - where: this branch's PR
   - done when: a checker-graded card is on the PR
   - evidence: the PR body's proof plan
   - verify: npm run queue:precheck; npm run card

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
