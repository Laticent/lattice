---
title: 🗂️ Refactor · plan 4277, then the save path 4278
owner: John Luke Picard · session_01DPMMjHeFgKHPoTsZwH8hvu
branch: chore/studio-local-save
pr: 4435
role: worker
desk: none
tags:
  - line:refactor-4277
line: refactor-4277
state: working
updated: 2026-12-21T12:28:03Z
budget: 2 agent runs (Opus) so far on this PR; trio (3) and the card grade to come
goal: Move the open deck's local save out of StudioShell.tsx unchanged (#4278)
waits_on: none
unblocks: the next save-path fix reads one 181-line file
---

## Where it stands
Commit 9b29196ef: `use-local-save.ts` holds the save, autosave, flush, page-exit and reload flush. 12 new unit tests
with 8 failing arms, 20/20 repeats, 5/5 under load. 210/210 existing vitest. Pre-push gates green. Draft PR #4435.

## Open questions
None.

## Next steps, in order
1. **P1 · Browser suites (claim 4, 8)**
   - why: the storage regressions are the real proof the move changed nothing
   - where: docs/e2e (list in the PR's claim 4), projects desktop, gecko, webkit-tablet
   - done when: all green on the three engines
   - evidence: the Playwright summary lines
   - verify: `cd docs && npx playwright test e2e/decks.spec.ts e2e/deck-vault.spec.ts --project=desktop --trace off`
2. **P2 · Adversarial trio, then one checker for review and grade**
   - why: the save path loses work if wrong (CLAUDE.md MAKER-CHECKER)
   - where: the diff of #4435
   - done when: findings fixed or answered
   - evidence: the trio's reports
   - verify: re-run claims 2 to 4 after any fix
3. **P3 · Claim 5 reading path, card, then ask the devices desk for claim 9**
   - why: the plan's acceptance check; the iPhone page exit needs a real device
   - where: PR body, the card
   - done when: card posted, `card ready #4435 <sha>` sent
   - evidence: the card
   - verify: `npm run queue:precheck`

## Gotchas met
- `liveSharedRef` is declared about 2,700 lines below the hook call, so it goes in as a stable getter, not the ref.
- Biome flags refs passed into a hook; the hook's two callbacks carry a biome-ignore with the reason.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Change storage formats, sync or conflict policy (#4278 notes).
