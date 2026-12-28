---
title: 🧪 fix — playground-map clock install (nightly 12-28 shard 14)
owner: John Luke Picard · session_01DPMMjGv7dyrUwwGQW6zEY4
branch: fix/playground-map-clock-install
pr: 4709
role: worker
desk: none
tags: []
line: fix-playground-map-clock-install
state: working
updated: 2026-12-28T17:30:21Z
budget: 0 agent runs (Opus)
goal: "Fix the 12-28 nightly red (clock.setFixedTime TypeError) at its root, with #34 evidence, to a 🚦 card on #4709"
waits_on: none
unblocks: none
---

## Where it stands
Nothing committed yet on this line of work.

## Open questions
None.

## Next steps, in order
1. **P1 · CI green, checker review, 🚦 card on #4709**
   - why: the flake desk waits on `card ready #4709 <sha>`
   - where: PR #4709, docs/e2e/playground-map.spec.ts
   - done when: CI green, card posted, card ready sent to the flake desk
   - evidence: forced and loaded arms in the PR body
   - verify: npm run queue:precheck exits 0

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
