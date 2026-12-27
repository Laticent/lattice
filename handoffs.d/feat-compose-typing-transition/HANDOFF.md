---
title: ⚡ Perf 3 · Compose typing off the urgent path
owner: John Luke Picard · session_01DPMMjHqwdwUMvPFUfBshGM
branch: feat/compose-typing-transition
pr: none yet
role: worker
desk: none
tags: []
line: perf-compose-typing
state: working
updated: 2026-12-27T15:39:46Z
budget: 1 agent run (Opus)
goal: a key typed in Compose reaches the screen without waiting for the whole Studio to redraw, and no text, caret or undo step is lost
waits_on: the 1.0.0 release, for merging only (the owner is releasing it now)
unblocks: none
---

## Where it stands
Step one is written, with its guard. Compose typing reaches the shell as a transition (`setSourceFromCompose`). At 40 slides and 4x CPU the letter's median went from about 160 to about 103 ms, measured before the review fixes. A checker read the diff and found three text-loss paths; all three are fixed with tests, and the ten guard tests pass in Chromium. Step two (the deck text out of the shell's render) is not built: Perf 9 designs the shell's new structure first (issue 4591). The note: `engineering/decisions/2026-12-27-compose-typing-transition.md`.

## Open questions
None.

## Next steps, in order
1. **P1 · Finish the proof**
   - why: the desk asked for 40 and 120 slides, unthrottled and at 4x, with Source not worse
   - where: `tools/typing-latency-census.mjs` (`EDITOR=compose CPU=4`), one docs build per arm
   - done when: the PR body has the full table with the spread
   - evidence: alternated runs on one machine
   - verify: rerun one cell
2. **P1 · Hold until 1.0.0 ships**
   - why: the owner is releasing 1.0.0 and this must not ride in it
   - where: the draft PR
   - done when: 1.0.0 is out, the branch is rebased on `main` and the proof is rerun
   - evidence: the rerun table
   - verify: `npm run queue:precheck`

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
