---
title: 🗄️ Storage B5 · S6c sync recovery point
owner: John Luke Picard · session_01DPMMjEsSbtgW2YfCCgVPDu
branch: feat/vault-sync-recovery-point
pr: 4203
role: worker
desk: none
tags:
  - line:storage-vault
  - plan:issue-3581
  - claim:test:docs/e2e/deck-vault.spec.ts#148
line: storage-vault
state: working
updated: 2026-12-14T15:03:21Z
budget: 3 agent runs (Opus) of this slice's 4 (the trio done; one card grader left); the line's cap is 38
goal: S6c sync recovery point (#3581)
waits_on: none
unblocks: the storage vault line's next slice
shipped: all seven done-whens; trio fixes
read_first: lib/drive-sync/README.md
claims:
  - test:docs/e2e/deck-vault.spec.ts#148
---

## Where it stands
Two commits pushed: S6c built, and the trio's findings fixed (3 agent runs of 4 spent: red-team, inversion, checker).
The red team broke the tombstone `known` list three ways; it is replaced by a Drive-time rule. The close property test
found a pre-existing crash-order bug (seed 29), fixed with a stamp written first, naming `prev`. Green: unit 235 (60
close seeds; six suites at once, twice), e2e 28/28 on desktop, mobile, webkit-phone, gecko at 4 workers, twice. Failing
arms run: no-refresh (main's shell), delete switch (main), presence off, delete races, the unsent guard, the crash rule.
CI: docs-build needed a route-budget note (studio +243 eager bytes), added. Usage level unknown (no rate_limit_event in the newest transcript page; the brief put the week near 45%).

## Open questions
- Cost: Drive units rise 3 to 10 times (README §Measured). Keep it, or cheaper polling? A ❓ card goes on the PR.

## Next steps, in order
1. **P1 · The cost question to the owner**
   - why: a 3 to 10x quota rise is the owner's call
   - where: ❓ card on #4203, `ask #4203`
   - done when: the card is posted
   - evidence: the card
   - verify: the command center
2. **P2 · PR ready and CI green**
   - why: the card needs a green head
   - where: #4203, ready for review
   - done when: CI green
   - evidence: checks
   - verify: queue:precheck
3. **P3 · Card grader, raise loop, 🚦 card**
   - why: HARD RULE #28
   - where: one checker (agent 4 of 4)
   - done when: card posted, desk told
   - evidence: the card
   - verify: the grader

## Gotchas met
- `framenavigated` fires for an overlay's history entry: count page loads with `load`.
- In WebKit, the switcher row's trash button shows only on hover: dispatch the click to it.
- On desktop the Library stays docked: its button closes it if it is open.
- A tight poll loop: a cycle that stops early (paused, wrong account) must count as a poll, or the next one is due at once.
- The notice limit is 60 characters; put the rest in `description`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Assert on milliseconds in e2e (#32): times are measured and attached; the controlled clock proves the bounds.
