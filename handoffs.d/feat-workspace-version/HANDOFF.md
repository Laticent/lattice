---
title: app updates
owner: unsigned (FEYBON_ACTOR not set) · session_015KSkL55etqptsT45m2BjjR
branch: feat/workspace-version
pr: none yet
role: worker
desk: none
tags: []
line: feat-workspace-version
state: working
updated: 2027-01-01T22:02:29Z
budget: 1 agent runs (Opus)
goal: Settings shows which version and build of Feybon is running; then the update design note
waits_on: none
unblocks: none
---

## Where it stands
Code, unit tests and an e2e spec are written. The full build, the two-commit comparison, the desktop app and the pictures are next.

## Open questions
None.

## Next steps, in order
1. **P1 · Prove the plan's rows, then the card**
   - why: 1.0.0 waits for the version number
   - where: this branch; the plan is in the PR body
   - done when: every row has an artifact and the checker has graded the card
   - evidence: e2e runs, two builds compared, a picture of the real Linux app
   - verify: open Settings, Tours and help, Version
2. **P2 · The update design**
   - why: the owner approved the plan and wants the whole design now, built after 1.0.0
   - where: engineering/decisions/ on its own branch
   - done when: the note, the owner's page and the trio's findings are in
   - evidence: sources with links, measured sizes
   - verify: the command center's brief lists the eight questions

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
