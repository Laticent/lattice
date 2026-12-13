---
title: 🧊 Cabina core · K2
owner: John Luke Picard · session_01DPMMjEDTqQ1bojteKDEv7X
branch: feat/cabina-approval-core
pr: 4164
role: worker
desk: none
tags:
  - line:cabina-core
  - plan:issue-4058
  - pr:4164
line: cabina-core
state: working
updated: 2026-12-13T22:26:19Z
budget: 3 agent runs (Opus); line total 11 of 11
goal: K2, the approval core and two adapters, behavior unchanged
waits_on: none
unblocks: K3 to K5 (card format, role cards, Cabina runs the extracted core)
---

## Where it stands
K2 is committed at b7fa49b on PR 4164: tools/cabina/core (words, approval), tools/cabina/adapters (claude-code,
github), the Lattice entry tools/cabina/gates/owner-merge-gate.mjs, and tools/build-merge-gate.mjs, which
writes the one-file gate (build:check step). The adversarial trio ran (red-team, inversion, checker); every
finding is fixed in that commit or logged as K3-K5 scope on #4058. Gate tests unchanged and green; gate-diff
agrees with main over 400,000 checks; a live run on PR 4164 gave the same four answers as main's gate.
c4fae8f fixes CodeQL's one alert (high): the afk regex could backtrack exponentially on "im\t"; the
redundant "im" is gone, same language (200,000 strings agree), gate-diff still agrees. ci green on a524709.

Takeover authority: owner event 9bff0fda-cd59-457e-a5a7-ea1b54857bfc (command center
session_01DPMMjEdJoA1BcdPpUq9DMd): the cabina-core line moved from the other account's sessions to this one.

## Open questions
- K3-K5 were budgeted to reuse H's checker, which is on the other account: they need a new checker agent,
  past the line's 11. Ask the owner with the K3 plan.
- Whether K1's corpus metric counts the generated gate or its sources (inversion): the owner's call.

## Next steps, in order
1. **P1 · CI green and the 🚦 card on PR 4164**
   - why: K2's done-when on #4058
   - where: PR 4164
   - done when: CI green and the card posted
   - evidence: the resumed checker's grade
   - verify: npm run queue:precheck
2. **P2 · After merge: one live refusal and one live stop through the real hook**
   - why: the hook runs origin/main's gate (#23)
   - where: any open PR, from this session
   - done when: two hook refusals, stale and stopped
   - evidence: the two refusals' text
   - verify: they name owner-merge-gate

## Gotchas met
- The pre-commit hook runs the whole unit suite when tools/build.js changes (about 10 minutes).
- test/unit/trama/route-worker.test.js failed once under full-suite load, passes alone: reported to the
  command center for the flake desk.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Hand-edit .claude/hooks/owner-merge-gate.mjs: edit tools/cabina, then npm run build.
