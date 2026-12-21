---
title: Deleted lists a deck at once, built-ins too
owner: John Luke Picard · session_01DPMMjG9JcuqJMJg5HbPSHe
branch: fix/deleted-list-staged-builtin
pr: 4457
role: worker
desk: none
tags: []
line: fix-deleted-list-staged-builtin
state: working
updated: 2026-12-21T20:06:40Z
budget: 2 agent runs (Opus)
goal: Pentimento §5 — Deleted undoes a delete from the moment it happens (staged decks, built-ins)
waits_on: none
unblocks: none
---

## Where it stands
Two commits pushed (1A staged rows, 2A built-ins). Unit and e2e green locally, failing arms red on main. CI running (ci:run). A checker is reviewing the code.

## Open questions
None.

## Next steps, in order
1. **P1 · fix the checker's findings, then its card grade**
   - why: #28, one checker reviews and grades
   - where: docs/src/components/studio/{trash-list.ts,DeletedList.tsx,studio-store.ts,deck-shelf-io.ts}
   - done when: findings fixed, CI green, screenshots at 1440/820/390 from the preview
   - evidence: e2e studio-deleted.spec.ts (6 new), unit trash-list/deck-vault tests
   - verify: E2E_PREBUILT=1 npx playwright test e2e/studio-deleted.spec.ts after npm run build:e2e
2. **P2 · followups.d note for the Library's own staged deletes**
   - why: out of scope here, logged per #18
   - where: followups.d/4457-p3-library-staged-in-deleted.md
   - done when: committed
   - evidence: the file
   - verify: ls followups.d

## Gotchas met
- build:e2e takes ~8 min; reuse it with E2E_PREBUILT=1.
- The deck switcher menu stays open after a row's delete: close it before the next switcher click.
- A notice Undo pressed later than 7 s races the purge timer under load: tests use Restore instead.

## Do not
- Push to a branch another session holds (HARD RULE #31).
