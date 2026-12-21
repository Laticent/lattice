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
updated: 2026-12-21T16:49:26Z
budget: 1 agent run (Opus), one checker reused for PR 3 and PR 4
goal: Lente PR 3, the Studio reads Lente's written slides
waits_on: none
unblocks: Lente PR 4 (panes through pages)
---

## Where it stands
Commits: b9e4ebbd BOM fix (closes 4433-p3), 3a66d2ca the written view (census 9 → 4), a101d15b F2 lint test, ecfbea72 and c6495325 the checker's splice fixes, 10fc99d8 the complexity refactor (quality ratchet) (replace never merges slides; delete keeps untouched bytes and the next slide's indent; CRLF). Checker reviewed plan and code; the re-review's one blocker is fixed. Evidence: deck-lint and coach output 0 diffs on 4,582 files; splice differs from main only on the named shapes plus blank lines; docs vitest 880 files green; e2e smoke desktop 218 passed; studio eager JS 632.6 KB gz (ceiling 635.4). A ❓ card on #4448 asks the owner about followups.d/2874-p3 (default 21:00 UTC: its own PR after PR 3).

## Open questions
None.

## Next steps, in order
1. **P1 · finish PR 3's evidence and card**
   - why: the plan's claims need artifacts before the card
   - where: PR #4448
   - done when: every plan row has evidence, checker graded, card posted
   - evidence: route bytes, e2e smoke, the corpus proof
   - verify: `npm run queue:precheck`, then `npm run card`
2. **P2 · PR 4, panes through pages()**
   - why: the last four census cutters
   - where: new branch from main after PR 3
   - done when: census at 0 cuts; pageOf KNOWN check is an equality
   - evidence: agreement test, demo deck, 1440/820/390 screenshots
   - verify: same checker; owner signs off moved export bytes

## Gotchas met
- A pre-commit hook reads the working tree: to split one file's changes across commits, stash the rest (`git stash push --keep-index --include-untracked`) first, or the hook tests a half-staged tree.
- Pre-commit affected tests take about 14 minutes on these files.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Fold followups.d/2874-p3 into PR 3: it needs per-part class plumbing in lint-core.
