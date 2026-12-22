---
title: Deleted at once
owner: John Luke Picard · session_01DPMMjG9JcuqJMJg5HbPSHe
branch: fix/deleted-list-staged-builtin
pr: 4457
role: worker
desk: none
tags: []
line: deleted-at-once
state: working
updated: 2026-12-22T00:10:13Z
budget: 2 agent runs (Opus)
goal: Deleted undoes a delete at once (Pentimento §5)
waits_on: none
unblocks: none
---

## Where it stands
#4453 folded in; main merged in at c192e54 (switcher row conflict: main's deck chip label kept). Fixed: the waiting Restore says so (5b8df33); a built-in deleted before the vault's first read reaches Deleted (studio-store `shelfWillTakeNewDecks`, StudioShell purge waits `decksReady`), each with a test red without it. iOS Simulator probe passed every step on bbf9493 (harness #1, comment 7930326079). The Simulator showed no held lock from a background tab: that claim is UNVERIFIED on a real iPhone. Next: CI on c192e54, PR body from prbody2.md, regrade, card.

## Open questions
None.

## Next steps, in order
1. **P1 · fix the checker's findings, then its card grade**
   - why: #28, one checker reviews and grades
   - where: docs/src/components/studio/
   - done when: findings fixed, CI green
   - evidence: e2e studio-deleted.spec.ts
   - verify: the e2e spec, 3 engines
2. **P2 · screenshots at 1440, 820, 390 from the preview**
   - why: claim 7
   - where: the preview
   - done when: on the card
   - evidence: the shots
   - verify: look at them

## Gotchas met
- build:e2e takes ~8 min; reuse it with E2E_PREBUILT=1.
- The deck switcher menu stays open after a row's delete: close it before the next switcher click.
- A notice Undo pressed later than 7 s races the purge timer under load: tests use Restore instead.

## Do not
- Push to a branch another session holds (HARD RULE #31).
