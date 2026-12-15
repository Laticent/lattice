---
title: 🗄️ Storage B6 · S6c sync recovery point
owner: John Luke Picard · session_01DPMMjHFWhXZ1V5GxgPXK5n
branch: feat/vault-sync-recovery-point
pr: 4203
role: worker
desk: none
tags:
  - line:storage-vault
  - plan:issue-3581
line: storage-vault
state: working
updated: 2026-12-15T21:27:52Z
budget: 1 agent run (Opus), the card grader, approved by the owner via the command center
goal: land
waits_on: none
unblocks: none
---

## Where it stands
Took the baton from Storage B5 (session_01DPMMjEsSbtgW2YfCCgVPDu, archived; its claim tags pass to this session).
Merged main (7468ff5): conflicts with #4230, #4250, #4252, #4257 resolved. A local delete stages with Undo (main) and
reuses `afterDeckGone`; a delete synced from another device keeps the S6c path; the deck-list event is one cancelable
event in studio-store, sent through the shelf bridge. Typecheck clean, 175 store/vault tests green, pre-commit hooks green.
Route budget (db86f52): studio eagerJsGz +270 B measured locally against main; 1,065 of the plan's 4,096 B used.

## Open questions
None.

## Next steps, in order
1. **P1 · CI green, then queue:precheck**
   - why: the card needs a green head
   - where: PR #4203
   - done when: every required check passes and `npm run queue:precheck` exits 0
   - evidence: the CI run and the precheck output
   - verify: `gh api repos/laticent/lattice/commits/<sha>/check-runs`
2. **P2 · Card: one checker, low effort; real-Drive row UNVERIFIED**
   - why: the owner merges on the card and runs real Drive after the 2026-12-20 12:00 UTC reset
   - where: PR #4203
   - done when: the card is on the PR and the command center has `card ready #4203 <sha>`
   - evidence: the card comment
   - verify: read the PR comments

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
