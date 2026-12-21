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
updated: 2026-12-21T21:54:00Z
budget: 2 agent runs (Opus)
goal: Deleted undoes a delete at once (Pentimento §5)
waits_on: none
unblocks: none
---

## Where it stands
#4453 folded in. "Restoring…" hang: Restore waits on a lock a suspended iOS tab holds; the row now says so (5b8df33, e2e red without it). An iOS Simulator probe (11e72f0) runs on the warm harness. Next: the probe's run, repeat and load runs, regrade, card.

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
