---
title: 🗄️ Storage C1
owner: James Tiberius Kirk · session_015KSkL4KoQamjZrxaCc7zFX
branch: claude/library-rename-keeps-edits
pr: none yet
role: worker
desk: none
tags: []
line: library-rename-keeps-edits
state: working
checkpoint: 25% (kirk)
updated: 2026-12-18T14:11:49Z
budget: 1 checker + 1 card grader (Opus)
goal: Use new name in decks keeps edits made during its checkpoint wait
waits_on: none (reports to 🗄️ Storage Desk, session_015KSkL6hnZ7mxGrfVp9WgXg)
unblocks: none
---

## Where it stands
Fix built and staged, not yet committed: `renameInDecks` (asset-refs.ts) renames the text as it is after the
checkpoint await; the shell's `replaceDeckSource` takes an updater run on `sourceRef.current`. 4 race tests red on the
old loop, green after; 50/50 idle and 50/50 under 4 CPU burners. Rename e2e 3/3 on desktop. Checker reviewing.

## Open questions
None.

## Next steps, in order
1. **P1 · Act on the checker, commit, open the PR**
   - why: the rename overwrote edits typed or saved by another tab during the wait
   - where: docs/src/components/studio/{asset-refs.ts,Library.tsx,StudioShell.tsx}
   - done when: checker findings fixed; PR open from the template; CI green with `ci:run`
   - evidence: asset-refs.test.ts `renameInDecks` red on the old loop, green now
   - verify: `npx vitest run src/components/studio/asset-refs.test.ts -t renameInDecks`
2. **P2 · 1 card grader, post the card, send the desk `card ready #N <sha>`**

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
