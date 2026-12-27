---
title: 1.0.0 release notes rewrite (release desk)
owner: John Luke Picard · session_01DPMMjJi6dgXqFx2cBWMEHt
branch: docs/release-notes-1-0-polish
pr: 4581
role: worker
desk: none
tags:
  - desk:release
  - line:release-1.0
  - pr:4581
line: release-notes-1.0
state: working
updated: 2026-12-27T14:03:00Z
budget: 7 agent runs (Opus), 3 personas, prose-checker twice, 1 checker, 2 copy+launch reviews
goal: rewrite release-notes/1.0.0.md for a first-time visitor, carded PR
waits_on: none
unblocks: none
---

## Where it stands
PR #4581: owner round applied (2026-12-27). History removed, "The fine print" renamed, opening in the home page's protected words with AI second, new hero of four jobs. Then the owner's load-bearing round: three ways in (Studio, CLI, desktop marked Coming) and exports as outcomes, one review applied. Next: checker grade, then card. After merge: /releases/<version>/ page PR (owner approved).

## Open questions
None.

## Next steps, in order
1. **P1 · Fix the checker's code-review findings, then card**
   - why: HARD RULE #28; the merge ask needs a graded card
   - where: PR #4581, proof plan and PR body in the PR
   - done when: CI green, checker grade posted with `npm run card`
   - evidence: the card on the PR
   - verify: `npm run queue:precheck` exits 0
2. **P1 · After #4581 merges: /releases/<version>/ page, its own PR from main**
   - why: owner approved; feybon.com links to no release or notes today
   - where: docs/src/pages, footer "What's new", renders release-notes/*.md
   - done when: no startup JS added, route budgets held, hero served from our site, site tests, carded
   - evidence: 390/820/1440 light and dark screenshots
   - verify: the card

## Gotchas met
- The pre-commit hook runs the full unit suite (about 14 minutes) when tools/ or release-notes/ change, and looks idle while it runs. Do not edit files during it.

## Do not
- Push to a branch another session holds (HARD RULE #31).
