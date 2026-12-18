---
title: 🗄️ Storage F2
owner: James Tiberius Kirk · session_015KSkL7NPmsQ97cdVe5RkST
branch: claude/vault-save-coalesce
pr: 4354
role: worker
desk: none
tags: []
line: vault-save-coalesce
state: working
updated: 2026-12-18T23:20:43Z
budget: 1 agent runs (Opus)
goal: saves land soon after typing on a loaded device (one waiting save per deck), from the
waits_on: the "after" e2e measurement at C1's load
unblocks: none
---

## Where it stands
Finding reported to the 🗄️ Storage Desk: the vault index hash never lags its file; the save queue ran every queued
save in full, one by one, so the vault trailed typing by up to ~35 s under load. Fix committed (74415dac) and pushed,
draft PR #4354 open. The checker's three findings are fixed with tests. Unit: 71/71, 5× alone and 5× under load.
Before at C1's load: median 18.5 s, p90 25.9 s, max 38.9 s, 1/40 over 30 s.

## Open questions
None.

## Next steps, in order
1. **P1 · Record the after numbers**
   - why: HARD RULE #19, the PR's Performance table
   - where: worktree ../lattice-4344 (instrumented #4344 build + diag spec docs/e2e/zz-vault-hash-diag.spec.ts, never pushed)
   - done when: after.log has 40 METRIC lines
   - evidence: METRIC lines, before.log vs after.log in the scratchpad
   - verify: the same run command as C1's comment on #3581
2. **P1 · Grader, card, "card ready #4354 <sha>" to the desk**
   - why: HARD RULE #28
   - where: PR #4354
   - done when: the card is on the PR
   - evidence: npm run card
   - verify: npm run queue:precheck exits 0

## Gotchas met
- Two saves queued in the same tick now merge: a test that needs the first save "out" waits one `handOff()`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Push to claude/open-deck-per-tab (#4344, Storage C2's).
