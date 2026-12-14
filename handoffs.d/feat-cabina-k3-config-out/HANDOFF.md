---
title: 🧊 Cabina core · K2
owner: John Luke Picard · session_01DPMMjEDTqQ1bojteKDEv7X
branch: feat/cabina-k3-config-out
pr: none yet
role: worker
desk: none
tags: [line:cabina-core, plan:issue-4058]
line: cabina-core
state: working
updated: 2026-12-14T01:32:00Z
budget: 0 agent runs (Opus); K3 trio (3) asked of the owner
goal: K3 of plan #4058, Lattice rules and Claude Code parsing out of the approval core
waits_on: none
unblocks: K4 and K5 of plan #4058
---

## Where it stands
K2 merged as #4164 (dcb41d9). Live hook refusals passed at dcb41d9 (#4164 comment 7684632795). This branch starts K3; first commit retires the live-hook follow-up.

## Open questions
- May K3 use 3 more agents for the trio? Asked through the command center.
- Fuzz baseline once the old gate goes (freeze the cases or keep a frozen gate): asked; pick is freeze the cases.

## Next steps, in order
1. **P1 · K3: Lattice rules out of the core**
   - why: the core still holds Lattice rules; K4 needs it clean
   - where: tools/cabina/core, adapters, gates
   - done when: items 1, 2, 4, 5 of #4058 comment 7684164540 done; gate-diff agrees with main
   - evidence: gate-diff vs main; gate tests 57/57; cabina tests
   - verify: tier 2 trio (merge gate), once the owner OKs the agents

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
