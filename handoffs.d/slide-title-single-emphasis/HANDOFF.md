---
title: 🔭 Lente A9 · link colors, pane links, titles, tools
owner: James Tiberius Kirk · session_015KSkL3ztdKZ3evxDK9KGuC
branch: claude/slide-title-single-emphasis
pr: 4394
role: worker
desk: none
tags: []
line: slide-title-single-emphasis
state: working
checkpoint: 90% (kirk)
updated: 2026-12-19T13:35:23Z
budget: 2 of 3 agent runs (owner 01fcc84c, allow 3 for titles); the checker is grading
goal: _Why_ now titles read Why now; snake_case stays
waits_on: the checker's grade, CI, then the owner's merge word and the lens decision
unblocks: the Lente line's tail (record
---

## Where it stands
80ca3e5d: clean() drops a flanking single `_` pair; code spans and escapes are held aside as punctuation. Rebased onto main b809d23e (merged onto #4371's kernel). PR #4394 is ready; CI running; the checker (same agent as the code review) is grading.

## Open questions
The owner decides on lens selection by a `_x_` section title: (a) ship as is (recommended) or (b) a Lente compatibility match.

## Next steps, in order
1. **P1 · Card for #4394**
   - why: the merge ask needs a graded card (#28)
   - where: PR #4394
   - done when: the card is on the PR and the desk has `card ready #4394 <sha>`
   - evidence: the checker's grade
   - verify: CI green; npm run queue:precheck exits 0 after npm run handoff -- close

## Gotchas met
- tools/regex-census.json must land with any lib/ regex change; regenerate with npm run regex:census -- --write (it needs npm ci --prefix tools/recheck).
- A ready PR's push builds only with ci:run on it; a label before a push can build the old head instead.

## Do not
- Push to a branch another session holds (HARD RULE #31).
