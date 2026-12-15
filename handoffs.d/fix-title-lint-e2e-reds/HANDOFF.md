---
title: 🧭 Concept vocabulary · title, name, pane
owner: John Luke Picard · session_01DPMMjGtyBpCUxiFtjF24oH
branch: fix/title-lint-e2e-reds
pr: 4150
role: worker
desk: none
tags:
  - area:studio
  - line:concept-vocabulary
line: fix-title-lint-e2e-reds
state: working
updated: 2026-12-15T01:52:45Z
budget: 3 agent runs (Opus)
goal: the full title model in
waits_on: none
unblocks: none
---

## Where it stands
Taken over on the owner's "take over fix/title-lint-e2e-reds", typed in this session (--override). Head 4a7954d.
Built: the inline "Title · not shown" field in Compose (the pane heading's frame, dashed, Suggested until typed;
a plain slide takes a typed ##), the layout menu holds choices only, the pane tag reads "Heading", the fill rule's
last step ("Quote · slide 7"), and a slide's title read above its panes (lib/core/slide-title.mjs, titleCensus).
The four e2e fixes from the previous holder stay. Local evidence: 99/99 e2e (desktop, mobile, webkit-phone, gecko),
26,660/26,660 unit, failing arms for the lint and the Compose field.

## Open questions
None.

## Next steps, in order
1. **P1 · CI green, card, merge ask**
   - why: the owner merges #4150 on a card
   - where: PR #4150
   - done when: CI green on the head, a checker-graded card on the PR, `card ready #4150 <sha>` sent
   - evidence: CI run, the card comment
   - verify: `npm run queue:precheck`

## Gotchas met
- A title with a comma is written quoted (`title="A, B"`): assert on the quoted form.
- The pre-commit hook runs the whole unit suite when lib/ changes (about 15 minutes).

## Do not
- Push to a branch another session holds (HARD RULE #31).
