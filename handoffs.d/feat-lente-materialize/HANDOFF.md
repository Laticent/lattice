---
title: 🔭 Lente A3 · spine and export
owner: John Luke Picard · session_01DPMMjJ5fefxDR3DmWeyRjf
branch: feat/lente-materialize
pr: 4137
role: worker
desk: none
tags:
  - desk:lente
  - line:lente-build
line: lente-build
state: working
updated: 2026-12-13T18:08:15Z
budget: 13 of 16 agent runs (Opus), line total; this session holds 1 (its card checker)
goal: PR 4 of
waits_on: none
unblocks: PR 5 (S13 Compose waits on S10)
---

## Where it stands
Draft PR open. #2053 guard measured (artifacts/measurements/guard-2053.md): +0.6 s at 38 slides, +1.6 s at 232; ❓ card posted (#4137 issuecomment-7677472576), `ask #4137` sent. Default: check on every export. S9 next.

## Open questions
None open. Answered: the Marp `<!-- hide -->` fix rides PR 4 as its own commit ("Fix it inside PR 4 (Recommended)", the owner via the command center, session_01DPMMjEdJoA1BcdPpUq9DMd event 8ea9c378-ce9c-460c-a006-7b28c73dbf63; relayed on #4063 issuecomment-7677187279).

## Next steps, in order
1. **P1 · S9 materialize and --lens**
   - why: #1853, the owner's export ask
   - where: lib/core/lente-host.mjs, docs/src/lib/lente/, bin/
   - done when: refusals and #2053 cases tested
   - evidence: tests + dark/light renders
   - verify: npm test
2. **P1 · Marp hide fix** (own commit; Marp export ignores old `<!-- hide -->`)
3. **P1 · S10 select, layout, approval v2**
4. **P1 · S11 handOver and the player's lens picker**

## Gotchas met
- A naive computed-style diff flags 100s of elements: the engine's own position marks (page numbers, progress, agenda) differ by design; the guard must skip them.

## Do not
- Push to a branch another session holds (HARD RULE #31).
