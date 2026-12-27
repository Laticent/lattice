---
title: Set-npm-tag workflow (release desk)
owner: John Luke Picard · session_01DPMMjGjHHBE4VWx7GXEqa3
branch: chore/npm-dist-tag-workflow
pr: 4644
role: worker
desk: none
tags:
  - line:release-1-0
  - origin:desk-release
  - pr:4644
line: chore-npm-dist-tag-workflow
state: working
updated: 2026-12-27T23:51:24Z
budget: 2 agent runs (Opus), plan checker and code-review checker (also grades)
goal: a dispatch-only workflow that moves an npm dist-tag
waits_on: none
unblocks: none
---

## Where it stands
Commits 6e08af1f and 25504a33 (the code-review fixes). Unit tests, failing arms, actionlint and the live dry run (npm 10 and 11) are done. Next: CI green with `ci:run`, then the grade by the same checker.

## Open questions
None.

## Next steps, in order
1. **P1 · Fix the checker's findings, drive CI green**
   - why: the merge gate needs a green head and a code review
   - where: PR #4644 checks
   - done when: CI green on the head, checker findings fixed
   - evidence: PR checks, checker reply
   - verify: `node --test test/unit/tools/npm-dist-tag*.js`
2. **P2 · Card**
   - why: HARD RULE #28
   - where: PR #4644
   - done when: the card is posted and the command center has `card ready`
   - evidence: the card comment
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
- With package.json touched, the pre-commit affected-tests hook runs the full unit suite (about 13 minutes).

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Run `npm dist-tag` or publish anything; never dispatch the workflow (the command center does, after merge).
