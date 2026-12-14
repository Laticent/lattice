---
title: 🧊 Cabina core · K2
owner: John Luke Picard · session_01DPMMjEDTqQ1bojteKDEv7X
branch: feat/cabina-k3-config-out
pr: 4175
role: worker
desk: none
tags: [line:cabina-core, plan:issue-4058]
line: cabina-core
state: working
updated: 2026-12-14T01:32:00Z
budget: 0 agent runs (Opus); K3 checker (1, option B) asked of the owner
goal: K3 of plan #4058, one card format and parser in the core (card reads and posts through the adapter moved to K5)
waits_on: none
unblocks: K4 and K5 of plan #4058
---

## Where it stands
K3 built: tools/cabina/core/card-format.mjs is the one card format and parser, on card-read.mjs (the only part the gate inlines). The gate, merge-eligible, cc-query and agent-card use them; Cabina's kit card.mjs renders through byte copies (scripts/card-read.mjs, scripts/card-format.mjs), and the kit build refuses a stale copy. card-diff over 128 real cards: 0 differences; gate-diff agrees with main on 2 seeds; 245 affected tests pass. Moving merge-eligible's and cc-query's GitHub reads and the card post into the adapter is in K5's row (#4058 amendment 7684973828). K2 merged as #4164 (dcb41d9). Live hook refusals passed at dcb41d9 (#4164 comment 7684632795). This branch starts K3; first commit retires the live-hook follow-up.

## Open questions
- The owner approved up to 3 agents for K3; the command center said to use 1 checker (option B). Used: 1 (12 of 14).
- I first misread K3 as the seam items; corrected on #4058 comment 7684681262.
- Fuzz baseline once the old gate goes (freeze the cases or keep a frozen gate): asked; pick is freeze the cases.

## Next steps, in order
1. **P1 · K3: one card format and parser in the core**
   - why: the gate, merge-eligible and cc-query each read the card; K5 needs Cabina on the same format
   - where: tools/cabina/core/card-read.mjs + card-format.mjs, the three readers, agent-card.js, the kit's card.mjs
   - done when: Lattice's afk and merge question read the same card as today; Cabina's card renders in that format
   - evidence: differential run over real cards (old readers vs new parser); gate-diff vs main; gate tests 57/57
   - verify: one checker that also grades (plan option B), once the owner OKs the agent

## Gotchas met
- The generator inlines a source module whole, so the gate's card module holds only what the gate calls (card-read.mjs); the rest is card-format.mjs.
- A kit fixture in a temp folder has no shared copy: the stale check runs only on the real kit.

## Do not
- Push to a branch another session holds (HARD RULE #31).
