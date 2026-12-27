---
title: ⚡ Perf 3 · Compose typing off the urgent path
owner: John Luke Picard · session_01DPMMjHqwdwUMvPFUfBshGM
branch: feat/compose-typing-transition
pr: 4604
role: worker
desk: none
tags: []
line: perf-compose-typing
state: working
updated: 2026-12-27T18:50:03Z
budget: 2 agent runs (Opus)
goal: a letter typed in Compose shows at once, and nothing typed is lost
waits_on: the 1.0.0 release, to merge
unblocks: none
---

## Where it stands
Step one is done and measured on the browser's own paint clock: at 4x CPU the letter's median went from 160 to 104 ms (40 slides) and from 232 to 176 (120 slides); Source is unchanged. Two reviews' findings are fixed, the second being a rare undo race. The wide browser suites pass on the final build. Step two (the deck text out of the shell's render) is sized in the note and not built: Perf 9 designs the shell's structure first (issue 4591). The note: `engineering/decisions/2026-12-27-compose-typing-transition.md`.

## Open questions
None.

## Next steps, in order
1. **P1 · Hold until 1.0.0 ships**
   - why: the owner is releasing 1.0.0 and this must not ride in it
   - where: the draft PR
   - done when: rebased after 1.0.0, proof rerun
   - evidence: the rerun table
   - verify: `npm run queue:precheck`

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
