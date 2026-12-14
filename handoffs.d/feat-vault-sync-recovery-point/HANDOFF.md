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
updated: 2026-12-14T13:52:25Z
budget: 0 agent runs (Opus) of this slice's 4 (the trio and one card grader); the line's cap is 38
goal: S6c sync recovery point (#3581)
waits_on: none
unblocks: the storage vault line's next slice
shipped: all seven done-whens, one commit
read_first: lib/drive-sync/README.md
claims:
  - test:docs/e2e/deck-vault.spec.ts#148
---

## Where it stands
One commit pushed: all seven done-whens built. The engine test passes 51 of 51 (the close property test also passed 40 extra seeds),
`drive-sync-live.spec.ts` is green on desktop, mobile, webkit-phone and gecko, and `decks.spec.ts` is green on desktop. Not done
yet (usage level unknown: no rate_limit_event in the newest transcript page; the brief put the week near 45%): the P7 failing arm, chip screenshots (1440, 820, 390, light and dark), the full `drive-sync.spec.ts` run on the new cadence,
#34 load runs, the adversarial trio, the ❓ cost card and the 🚦 card.

## Open questions
- Cost: polling every 10 s and promoting every 4 s raise Drive units 3 to 10 times (README §Measured). Keep it, or make it cheaper? A ❓ card goes on the PR.

## Next steps, in order
1. **P1 · Failing arm for no refresh between Studios**
   - why: done-when 7 asks for one
   - where: main's shelf + shell, this e2e
   - done when: live spec fails on main
   - evidence: the failing run's output in the PR body
   - verify: the trio
2. **P2 · Screenshots of "Saved to Drive at"**
   - why: done-when 4 and the website rule
   - where: AccountChip menu at 1440, 820 and 390, light and dark
   - done when: SendUserFile to the owner
   - evidence: PNGs, never committed
   - verify: card grader
3. **P3 · Load runs (#34) and the full drive-sync spec**
   - why: a test proves it holds under load before it lands
   - where: engine.test.ts; drive-sync specs
   - done when: green, repeat green
   - evidence: run output in the PR body
   - verify: card grader
4. **P4 · The adversarial trio, then the ❓ cost card and the 🚦 card**
   - why: a novel change in sync, the owner's data-loss fear
   - where: red-team, inversion, checker; then `npm run card`
   - done when: card posted, desk told
   - evidence: card on the PR
   - verify: card grader

## Gotchas met
- `framenavigated` fires for an overlay's history entry: count page loads with `load`.
- In WebKit, the switcher row's trash button shows only on hover: dispatch the click to it.
- On desktop the Library stays docked: its button closes it if it is open.
- A tight poll loop: a cycle that stops early (paused, wrong account) must count as a poll, or the next one is due at once.
- The notice limit is 60 characters; put the rest in `description`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Assert on milliseconds in e2e (#32): times are measured and attached; the controlled clock proves the bounds.
