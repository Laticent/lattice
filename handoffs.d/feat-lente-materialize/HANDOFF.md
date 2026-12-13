---
title: 🔭 Lente A3 · spine and export
owner: John Luke Picard · session_01DPMMjJ5fefxDR3DmWeyRjf
branch: feat/lente-materialize
pr: none yet
role: worker
desk: none
tags:
  - desk:lente
  - line:lente-build
line: lente-build
state: working
updated: 2026-12-13T17:55:04Z
budget: 13 of 16 agent runs (Opus), line total; this session holds 1 (its card checker)
goal: PR 4 of
waits_on: none
unblocks: PR 5 (S13 Compose waits on S10)
---

## Where it stands
Nothing committed yet on this line of work.

## Open questions
None open. Answered: the Marp `<!-- hide -->` fix rides PR 4 as its own commit ("Fix it inside PR 4 (Recommended)", the owner via the command center, session_01DPMMjEdJoA1BcdPpUq9DMd event 8ea9c378-ce9c-460c-a006-7b28c73dbf63; relayed on #4063 issuecomment-7677187279).

## Next steps, in order
1. **P1 · Measure the #2053 guard (note §12)**
   - why: §12 says the check runs on every export; over ~1 s per export goes to the owner as a ❓ card
   - where: a prototype computed-style diff, full deck vs materialized deck
   - done when: a number per export on a real deck, recorded here
   - evidence: artifacts/measurements/
   - verify: rerun the script
2. **P1 · S9 materialize and --lens**
   - why: #1853, the owner's export ask
   - where: lib/core/lente-host.mjs, docs/src/lib/lente/, bin/
   - done when: each refusal reason tested; #2053's two cases against the full deck
   - evidence: tests + dark/light renders
   - verify: npm test
3. **P1 · Marp hide fix** (own commit; Marp export ignores old `<!-- hide -->`)
4. **P1 · S10 select, layout, approval v2**
5. **P1 · S11 handOver and the player's lens picker**

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
