---
title: 🗄️ Storage A3 · vault trash (7-day grace)
owner: John Luke Picard · session_01DPMMjJWB3QDMtvpRPJtJj7
branch: fix/two-tab-stale-boot-cache
pr: 4250
role: worker
desk: none
tags:
  - line:storage
  - area:studio
line: fix-two-tab-stale-boot-cache
state: working
updated: 2026-12-15T03:57:59Z
budget: 0 agent runs (Opus); 1 checker started and stopped unreported, counted by the desk
goal: a stale tab's reload never deletes another tab's newer deck save
waits_on: the desk's word on 1 checker + 1 grader (owner)
unblocks: none
---

## Where it stands
Fix committed and pushed (cbf0903b amended): the boot cache names `fromSum`, the base of the first unconfirmed save. 3 unit tests red on main, 3 failing arms red, repeat 10/10, studio+vault unit tier 5615/5615. Draft PR #4250. Local e2e rerun pending (an earlier run failed to build on a stale lente dist; rebuilt).

## Open questions
None.

## Next steps, in order
1. **P1 · Evidence and CI for #4250**
   - why: the save path needs real-browser proof before review
   - where: docs/e2e/typed-text-invariant.spec.ts, deck-vault.spec.ts; CI on #4250
   - done when: e2e green on three engines, load run at real load, CI green
   - evidence: logs in the scratchpad, CI check runs
   - verify: no stray preview server before each run
2. **P2 · Review and card, on the desk's word**
   - why: save path = blast radius; needs a checker, then the 🚦 card
   - where: #4250
   - done when: checker ship, card posted, `card ready #4250 <sha>` sent
   - evidence: the card on the PR
   - verify: precheck exits 0

## Gotchas met
- `@/lib/lente` resolves to its dist/: after switching to a new main, run `npm run lente-lib:build` or the docs build fails on a missing export.
- A stray preview-e2e server makes Playwright reuse a stale build (engineering/gotchas/docs-site.md:325).

## Do not
- Push to a branch another session holds (HARD RULE #31).
