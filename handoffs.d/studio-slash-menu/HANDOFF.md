---
title: studio slash menu
owner: John Luke Picard · session_01DPMMjHUHeTAdQdX6qMpJRG
branch: studio/slash-menu
pr: 4258
role: worker
desk: none
tags: []
line: studio-slash-menu
state: working
updated: 2026-12-15T14:16:38Z
budget: 1 agent run (Opus), the card checker, not yet spent
goal: a slash action menu in the Studio chat, carded and ready for the owner's merge
waits_on: none
unblocks: the /feedback hint chip
---

## Where it stands
PR #4258 is open. Built: the / menu, the / button, SLASH_NAMES and PROMPT_ACTIONS. The owner signed off on the
renders (head d013770) and accepted the textbox role in place of a combobox role. The e2e spec passes 15/15 across
desktop, mobile, the touch projects, Gecko and webkit-phone. At 44cfebb, two CI reds on d013770 are fixed (the
route budget declares +703; the skill names no repo path). CI is running on 44cfebb.

## Open questions
None.

## Next steps, in order
1. **P1 · Card #4258**
   - why: the merge ask needs a graded card on the PR (#28)
   - where: PR #4258, `npm run card`
   - done when: CI is green on the head, `npm run queue:precheck` exits 0, the card is posted, and the command center has the card-ready line with the head sha and level
   - evidence: one checker's grade on the head
   - verify: the card names the current head sha

## Gotchas met
- At 820px, `openChat` times out: use `openChatAtWidth`.
- CI's route budget measures chunk moves that a local single-file estimate misses: declare the CI number.
- Shipped skills (design/skills) must name no repo path outside `<!-- repo-only -->`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
