---
title: 🔭 Lente A · PR 4 (panes through pages)
owner: John Luke Picard · session_01DPMMjJLY7CHZTWq7nWdc5B
branch: feat/lente-panes-through-pages
pr: none yet
role: worker
desk: none
tags:
  - line:lente-code-complete
line: lente-code-complete
state: working
updated: 2026-12-21T19:39:20Z
budget: 1 agent run (Opus) — checker a275a6fdbeb0b67e8, reused for plan, code review and grade
goal: Lente PR 4 — the Studio's pane maps, narration fold and preview count read Lente; census at 0 cuts
waits_on: none
unblocks: Session B's PR 8 close-out of
---

## Where it stands
PR 4 code complete and verified locally: `pageRuns` and `pageOf({ shown })` in lib/core/lente-host.mjs; the preview,
Present, narration fold, rendered-index, hiddenAuthoredSlides and the deck chip read them; census 0 cuts; the
agreement test's arm is an equality (12/12 with the real CLI). Narration moves on heading-split and leading
link-definition decks only (panes decks byte-identical, snapshot in .scratch/p4/). The proof plan is in the PR body.

## Open questions
- The export-byte stop: Studio narration (and PDF review comments on a deck that opens with a link definition) moved.
  The owner's dark and light sign-off goes through the command center before merge.

## Next steps, in order
1. **P1 · drive PR 4 to the card**
   - why: the last four census cutters
   - where: feat/lente-panes-through-pages
   - done when: CI green; the checker's code review fixed; card posted; owner's export-byte sign-off asked
   - evidence: the PR body's proof plan rows
   - verify: checker a275a6fdbeb0b67e8 grades
2. **P2 · watch #4452 to its merge** (parked at the gate; no push to it)

## Gotchas met
- The quality scan reads untracked files: a throwaway test in docs/src counts as a clone. Keep scratch tests out.
- The dev server's Studio needs the editor found by `state: 'attached'` at 820 and 390 px (the editor is hidden there).
- The follow-ups' `origin` must match the PR number: they are held in the scratchpad until the draft PR exists.

## Do not
- Push to a branch another session holds (HARD RULE #31).
