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
line: lens-tag-contradiction
state: working
checkpoint: 25% (kirk)
updated: 2026-12-18T14:14:13Z
budget: 1 agent runs (Opus)
goal: Warn when a slide's lens tags contradict.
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
None left on the branch: this session grades and posts the card, then runs the post-merge steps.

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge, or arm auto-merge, without the owner's own word.
