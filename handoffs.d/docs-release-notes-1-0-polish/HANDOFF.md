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
line: docs-release-notes-1-0-polish
state: working
updated: 2026-12-27T13:14:36Z
budget: 6 agent runs (Opus), 3 personas, prose-checker twice, 1 checker
goal: rewrite release-notes/1.0.0.md for a first-time visitor, carded PR
waits_on: tag rename v1.0.0 to v0.9.0 (another session) before merge
unblocks: none
---

## Where it stands
Draft PR #4581 pushed: notes rewritten after 3 persona reviews and 2 prose-checker rounds, hero image, Getting started section, generator change with tests. The checker is doing the code review.

## Open questions
None.

## Next steps, in order
1. **P1 · Fix the checker's code-review findings, then card**
   - why: HARD RULE #28; the merge ask needs a graded card
   - where: PR #4581, proof plan and PR body in the PR
   - done when: CI green, checker grade posted with `npm run card`
   - evidence: the card on the PR
   - verify: `npm run queue:precheck` exits 0
2. **P1 · Recheck the tag rename before merge**
   - why: the notes say the preview "is now v0.9.0"
   - where: `git ls-remote --tags origin v0.9.0 v1.0.0`
   - done when: v0.9.0 exists and v1.0.0 is gone
   - evidence: the ls-remote output on the card
   - verify: ask the command center

## Gotchas met
- The pre-commit hook runs the full unit suite (about 14 minutes) when tools/ or release-notes/ change, and looks idle while it runs. Do not edit files during it.

## Do not
- Push to a branch another session holds (HARD RULE #31).
