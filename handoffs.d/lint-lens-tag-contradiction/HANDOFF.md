---
title: 🔭 Lente A7
owner: James Tiberius Kirk · session_015KSkL4mcSBBmck79BEAJWA
branch: claude/lint-lens-tag-contradiction
pr: 4311
role: worker
desk: none
tags:
  - lint
  - lente
line: lint-lens-tag-contradiction
state: working
checkpoint: 25% (kirk)
updated: 2026-12-18T14:14:13Z
budget: 1 agent runs (Opus)
goal: An author is told when a slide's lens tags contradict (`tag-contradiction` in lint-core).
waits_on: none
unblocks: the Lente line's tail (#4063)
---

## Where it stands
PR #4311 open on head 0952549; every CI check green. `tag-contradiction` lives in
`lib/authoring/lint-core.js` with a `rules.md` row; Lente's validator copy is removed (HARD RULE #7).
Exported bytes identical main vs branch. Local integration and venue gates passed; regress running.
One checker (pre-commit) used; the card grader is next.

## Open questions
None.

## Next steps, in order
1. **P1 · Grade and post the 🚦 card**
   - why: the merge ask needs a conforming card (#28)
   - where: PR #4311
   - done when: `npm run card` posted on the current head and the desk got `card ready #4311 <sha>`
   - evidence: card comment URL
   - verify: `npm run queue:precheck` exits 0
2. **P2 · Post-merge steps** after `#4311 merged at <sha>` from the command center.

## Gotchas met
- The CLI is `node lattice.js`, not `bin/lattice.js`.
- `--lens` exports need the registry plus an approval hash; use `examples/lens-export.md --lens board`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge, or arm auto-merge, without the owner's own word.
