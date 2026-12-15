---
title: 🧭 Concept vocabulary · title, name, pane
owner: John Luke Picard · session_01DPMMjGtyBpCUxiFtjF24oH
branch: feat/title-readers
pr: none yet
role: worker
desk: none
tags:
  - area:engine
  - line:concept-vocabulary
line: title-readers
state: working
updated: 2026-12-15T14:23:25Z
budget: 0 agent runs (Opus)
goal: readers get a not-shown title; warn only for lensed slides
waits_on: none
unblocks: none
---

## Where it stands
The command center's follow-ups after #4150 (one branch, one PR, one commit per item).
Item 1 done in 2f4dc913: a slide's record `title=` is its section's aria-label; the player's article heads the slide
with it; a pane's title stays the pane's. Unit tests and failing arms green.

## Open questions
None.

## Next steps, in order
1. **P1 · title-missing only for a lensed slide**
   - why: the owner's 2026-12-14 decision
   - where: lib/authoring/slide-titles.js, lib/core/slide-title.mjs
   - done when: no warning without a lens tag
   - evidence: lint tests with and without lens
   - verify: tier 1 checker
2. **P2 · renders to the command center, then the card**
   - why: exported HTML bytes change (owner sign-off)
   - where: a demo deck, dark and light
   - done when: the owner signs off
   - evidence: the renders
   - verify: the card's checker

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
