---
title: 🔭 Lente A · PR 3 and PR 4 (Studio lint on Lente; panes through pages)
owner: John Luke Picard · session_01DPMMjGXtRBNLWVVyqJzBDF
branch: feat/lente-studio-written-view
pr: 4448
role: worker
desk: none
tags:
  - line:lente-code-complete
line: lente-code-complete
state: working
updated: 2026-12-21T15:31:47Z
budget: 1 agent run (Opus), one checker reused for PR 3 and PR 4
goal: Lente PR 3, the Studio's slide list, lint, coach and chat read Lente's written slides
waits_on: none
unblocks: Lente PR 4 (panes through pages)
---

## Where it stands
Three commits: b9e4ebbd (a BOM after the front matter is text, closes followups.d/4433-p3) and 3a66d2ca (deck-lint, coach and the chat splice read `writtenSlideSpans`; census 9 → 4), a101d15b (the F2 lint test). Draft PR #4448 holds the proof plan, reviewed by the checker (8 fixes taken). A ❓ card asks the owner about followups.d/2874-p3 (default at 21:00 UTC: its own PR after PR 3). Docs vitest green (880 files); corpus proof: deck-lint and coach byte-identical on 4,581 tracked .md files.

## Open questions
None.

## Next steps, in order
1. **P1 · finish PR 3's evidence and card**
   - why: the plan's claims need artifacts before the card
   - where: PR #4448
   - done when: every plan row has evidence, checker graded, card posted
   - evidence: corpus proof script (scratchpad corpus-proof.mjs, copy into the PR body), route budget from a docs build, e2e smoke at desktop
   - verify: `npm run queue:precheck`, then `npm run card`
2. **P2 · PR 4, panes through pages()**
   - why: the last four census cutters
   - where: new branch from main after PR 3
   - done when: census at 0 cuts; pageOf KNOWN check is an equality
   - evidence: agreement test, demo deck, 1440/820/390 screenshots
   - verify: same checker; export bytes may move: owner's dark and light sign-off

## Gotchas met
- A pre-commit hook reads the working tree: to split one file's changes across commits, stash the rest (`git stash push --keep-index --include-untracked`) first, or the hook tests a half-staged tree.
- Pre-commit affected tests take about 14 minutes on these files.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Fold followups.d/2874-p3 into PR 3: it needs per-part class plumbing in lint-core.
