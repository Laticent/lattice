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
line: title-model
state: working
updated: 2026-12-15T02:37:04Z
budget: 3 agent runs (Opus)
goal: one title per slide, one heading per pane
waits_on: none
unblocks: none
---

## Where it stands
Taken over on the owner's "take over fix/title-lint-e2e-reds", typed in this session (--override).
Built: the inline "Title · not shown" field in Compose, shown only for a component with no h1/h2 slot in its manifest
(today quote and big-number), read from the catalog; any other slide takes a typed ##. The layout menu holds choices only,
the pane tag reads "Heading", the fill rule's last step ("Quote · slide 7"), and a slide's title read above its panes.
The checker's first grade (MEDIUM) found the field on columns and image slides, and the caret lost when a title is
cleared; both fixed in 733d23d, with tests and failing arms. The four e2e fixes from the previous holder stay.

## Open questions
None.

## Next steps, in order
1. **P1 · CI green, card, merge ask**
   - why: the owner merges #4150 on a card
   - where: PR #4150
   - done when: CI green and a graded card on the PR
   - evidence: CI run, the card comment
   - verify: `npm run queue:precheck`

## Gotchas met
- A title with a comma is written quoted (`title="A, B"`): assert on the quoted form.
- The pre-commit hook runs the whole unit suite when lib/ changes (about 15 minutes).

## Do not
- Push to a branch another session holds (HARD RULE #31).
