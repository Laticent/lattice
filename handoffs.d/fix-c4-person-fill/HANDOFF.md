---
title: 🧪 Flake · mermaid C4 fillType0 (integration nightly)
owner: John Luke Picard · session_01DPMMjG91znV5btR1UjXRTF
branch: claude/fix-c4-person-fill
pr: 4172
role: worker
desk: none
tags:
  - flaky-test
  - area:diagrams
line: fix-c4-person-fill
state: working
checkpoint: 25% (picard)
updated: 2026-12-14T02:11:43Z
budget: 0 agent runs (Opus)
goal: the nightly C4 palette test is green for the right reason
waits_on: none
unblocks: none
---

## Where it stands
Stale assertion, not a product regression: #4083 (58b3dbc) made c4Colors send var(--cat-N-pale); the nightly-only arm pinned hex. Test fixed in #4172 (a45be58), CI green. #34 arms done (failing arm, 5/5 repeat, under load). PR render slice passed; venue + regress running for the card.

## Open questions
None.

## Next steps, in order
1. **P1 · Pre-merge card on #4172**
   - why: the merge ask needs a graded card (#28)
   - where: PR #4172
   - done when: the graded card is on the PR
   - evidence: render slice, venue, regress logs in .scratch/waits/
   - verify: card comment on the PR at the current head
2. **P2 · Post-merge steps**
   - why: workflow/post-merge.md
   - where: PR #4172
   - done when: standup and brief posted; Flake Desk told
   - evidence: the comments
   - verify: main carries the fix

## Gotchas met
- The C4 arm lives in the nightly integration tier only, so the merge queue never ran it.

## Do not
- Push to a branch another session holds (HARD RULE #31).
