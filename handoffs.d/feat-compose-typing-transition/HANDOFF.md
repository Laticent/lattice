---
title: ⚡ Perf 3 · Compose typing off the urgent path
owner: James Tiberius Kirk · session_015KSkL4L52oAwwRWAnNXXfx
branch: feat/compose-typing-transition
pr: 4604
role: worker
desk: none
tags: []
line: perf-compose-typing
state: working
checkpoint: 25% (kirk)
updated: 2026-12-30T16:48:07Z
budget: 2 agent runs (Opus)
goal: a letter typed in Compose shows at once, and nothing typed is lost
waits_on: none
unblocks: none
---

## Where it stands
Main is merged in up to 4266d11c9, with #4782. The gain is still there, but Firefox got slower: the preview drew inside the letter's own frame. `FocusedPreview.tsx` now draws right after that frame, and typing in both editors is faster than on main. Browser tests pass, 137, and 220 more under load. The timings in the PR body and the note are the old ones. The owner's approved plan has this before the release (S14, issue 4591). Step two (the deck text out of the shell's render) is not built.

## Open questions
None.

## Next steps, in order
1. **P1 · Final timings, main against this branch**
   - why: the card needs them, with when the slide is done changing
   - where: this branch, 40 and 120 slides, 3 browsers, phone size
   - done when: the note and the PR body carry the new tables
   - evidence: the table in the PR body
   - verify: the slide is not done later than on main
2. **P2 · Grade and card**
   - why: the owner merges from the card
   - where: the PR
   - done when: graded, run on the Simulator, card posted
   - evidence: the card
   - verify: `npm run queue:precheck`

## Gotchas met
- Check typing with Undo, an input method, a deck switch and a tab close. Close this folder and take the PR out of draft before the card.

## Do not
- Push to a branch another session holds (HARD RULE #31).
