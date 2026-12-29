---
title: 🗂️ Two tabs on one deck (#4641)
owner: James Tiberius Kirk · session_015KSkL7PR3LMxu5oCZ3BNgc
branch: fix/two-tabs-start-from-saved-text
pr: 4641
role: worker
desk: none
tags:
  - area:studio
  - line:release-1-0
  - origin:command-center
  - plan:issue-4591
  - pr:4641
line: release-1-0
state: working
updated: 2026-12-29T03:13:53Z
budget: 0 agent runs (Opus)
goal: a clear yes or no on
waits_on: the owner's answer on two tabs in 1.0.0
unblocks: the 1.0.0 gate (#3449)
---

## Where it stands
The one try at way A failed on 29 Dec: it still doubles the line in two of three orders where main never does.
Result, patch and test code: https://github.com/Laticent/feybon/issues/4728#issuecomment-8172691266
No product code changed on this branch since 2a95675f8. The PR is a draft. The old card is void.
Baton taken with the owner's word: session_015KSkL7vT5yfzhrQjR7ivY8, event 1ffb457c-f5de-40fa-a9f5-52da9dd4f85d.

## Open questions
Leave two tabs as today in 1.0.0 and do #4693 right after, or hold 1.0.0 for #4693.

## Next steps, in order
1. **P1 · Act on the owner's answer**
   - why: 1.0.0 needs a decision on two tabs
   - where: #4641 and #4693
   - done when: the answer is quoted on the PR and this branch is released
   - evidence: the PR comment with the session and event of the answer
   - verify: npm run baton -- status
2. **P2 · Repair two tabs in #4693**
   - why: it gives each page load its own id, which way A lacked
   - where: #4693, steps 3 to 5 of its plan
   - done when: the known-fault test in two-tabs-start.test.ts expects the line once and passes
   - evidence: the seeds and sets in the rule on #4728, beside main
   - verify: tier 1 checker, because it is storage code

## Gotchas met
- A tab takes its slot at its first save, so an open tab can get a closed tab's slot and client id. A slot can't say who wrote a line.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge #4641 from its old card.
