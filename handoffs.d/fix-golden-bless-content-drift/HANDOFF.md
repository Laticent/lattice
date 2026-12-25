---
title: 🏷️ Feybon SB · golden-bless sees metadata drift
owner: John Luke Picard · session_01DPMMjGiTR4Y4AjZwTxjj8t
branch: fix/golden-bless-content-drift
pr: 4535
role: worker
desk: none
tags:
  - line:feybon
  - slice:SB
  - pr:4535
line: fix-golden-bless-content-drift
state: working
updated: 2026-12-25T00:08:57Z
budget: "1 agent run (Opus): plan checker"
goal: the nightly bless rewrites every golden whose content (metadata, fonts, words) changed, so the Feybon rename reaches all 713 gate-covered goldens
waits_on: none
unblocks: "#4534 merging with 'lattice nowhere' reachable"
---

## Where it stands
c3064bea on the branch: tools/lib/golden-content.mjs (content fingerprint), gate wired, bless digest and
control updated, unit + integration tests with failing arms, decision note. Draft PR #4535 with the proof plan,
reviewed by a low-effort checker. Full corpus check: 9 content-only drifts on main, all real stale goldens.

## Open questions
None.

## Next steps, in order
1. **P1 · Rename simulation (claim 7)**
   - why: proves the post-merge bless rewrites every gate-covered golden
   - where: a base tree at HEAD with write-pdf.mjs Creator/Producer renamed; `regression-gate.mjs --promote`
   - done when: changed PDFs == goldens the gate covers (713)
   - evidence: the run's count, in the PR's Measurements table
   - verify: `git status --porcelain -- '*.pdf' | wc -l` in that tree
2. **P2 · #34 repeat proof, code checker, card**
   - why: the merge bar
   - where: the three test files; engineering/workflow/pre-merge-card.md
   - done when: 20x green and green under load; card posted; desk sent `card ready #4535 <sha>`
   - evidence: loop counts in the card
   - verify: `npm run card`

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
