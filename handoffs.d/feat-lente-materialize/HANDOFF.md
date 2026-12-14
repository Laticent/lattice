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
checkpoint: 25% (picard)
updated: 2026-12-14T07:15:31Z
budget: 13 of 16 agent runs (Opus), line total; this session holds 1 (its card checker)
goal: PR 4 of
waits_on: none
unblocks: PR 5 (S13 Compose waits on S10)
---

## Where it stands
S9, the Marp hide fix, S10 and S11 are committed (dbb79e8 last). Sign-off renders are in artifacts/renders.

## Open questions
Open: the owner's export sign-off ("not yet", command center event 496e301f; hold the card). Answered: the agent budget is 17 and this session runs the independent review (the owner in the desk's session, question tool, 2026-12-13 ~21:55Z, relayed by the desk and confirmed by the command center). Answered: the #2053 check runs on every export ("Every export", the owner via the command center, session_01DPMMjEdJoA1BcdPpUq9DMd event cf1cab73-e64e-43c8-be53-b6124bf2b91e). Answered: the Marp `<!-- hide -->` fix rides PR 4 as its own commit ("Fix it inside PR 4 (Recommended)", the owner via the command center, session_01DPMMjEdJoA1BcdPpUq9DMd event 8ea9c378-ce9c-460c-a006-7b28c73dbf63; relayed on #4063 issuecomment-7677187279).

## Next steps, in order
1. **P1 · Owner's dark and light export sign-off**
   - why: PR 4 changes exported bytes
   - where: the renders comment on #4137
   - done when: the owner signs off through the command center
   - evidence: artifacts/renders
   - verify: the PR comment
2. **P1 · Card checker, raise loop, merge card**

## Gotchas met
- The pre-commit unit suite takes about 16 minutes here: never wrap `git commit` in a timeout, run it in the background.
- A naive computed-style diff flags 100s of elements: the engine's own position marks (page numbers, progress, agenda) differ by design; the guard must skip them.

## Do not
- Push to a branch another session holds (HARD RULE #31).
