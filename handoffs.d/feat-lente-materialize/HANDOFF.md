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
updated: 2026-12-13T20:15:20Z
budget: 13 of 16 agent runs (Opus), line total; this session holds 1 (its card checker)
goal: PR 4 of
waits_on: none
unblocks: PR 5 (S13 Compose waits on S10)
---

## Where it stands
S9 committed (554c953). Marp hide fix committed (0a59e8e): bakeHidden's gate missed `<!-- _hide -->` and withMarpDirectivesOnly dropped `_hide`; both fixed, rendered with marp-core. Next: S10 (draft core in the session scratchpad, approve.ts: lensMembers, approvalHashV2, docLensEligibility).

## Open questions
None open. Answered: the #2053 check runs on every export ("Every export", the owner via the command center, session_01DPMMjEdJoA1BcdPpUq9DMd event cf1cab73-e64e-43c8-be53-b6124bf2b91e). Answered: the Marp `<!-- hide -->` fix rides PR 4 as its own commit ("Fix it inside PR 4 (Recommended)", the owner via the command center, session_01DPMMjEdJoA1BcdPpUq9DMd event 8ea9c378-ce9c-460c-a006-7b28c73dbf63; relayed on #4063 issuecomment-7677187279).

## Next steps, in order
1. **P1 · S10 select, layout, approval v2**
2. **P1 · S11 handOver and the player's lens picker**

## Gotchas met
- The pre-commit unit suite takes about 16 minutes here: never wrap `git commit` in a timeout, run it in the background.
- A naive computed-style diff flags 100s of elements: the engine's own position marks (page numbers, progress, agenda) differ by design; the guard must skip them.

## Do not
- Push to a branch another session holds (HARD RULE #31).
