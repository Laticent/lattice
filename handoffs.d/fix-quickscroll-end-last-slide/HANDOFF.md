---
title: "〰️ Fix: scroll-to-end lands on the top of the last slide (Source + Compose)"
owner: James Tiberius Kirk · session_015KSkL4onfQytKjN5pNEZM2
branch: fix/quickscroll-end-last-slide
pr: none yet
role: worker
desk: none
tags:
  - area:studio
  - claim:followup:3677-p1-quickscroll-does-not-end-editor-framing
  - claim:quick-scroll-editor-end
  - desk:jank
  - origin:desk-jank
line: fix-quickscroll-end-last-slide
state: working
updated: 2026-12-18T05:13:34Z
budget: 0 agent runs (Opus)
goal: QuickScroll Jump to bottom lands the top of the last slide at the pane top in Source and Compose, guarded by e2e and unit tests
waits_on: none
unblocks: none
---

## Where it stands
Two commits pushed: 5eb752767 (the jump lands on the last slide's top: kernel `endTop`/`offTarget`/`pastEndRoom`,
QuickScroll `endAt` + `data-quick-scroll-jump`, Source `sourceEnd`, Compose `composeEnd` + `--cs-end-room`) and 8d7c35caa
(a jump ends a rail pick's framing via `onJump`; followups.d/3677 deleted). Evidence (local, Chromium/WebKit/Firefox):
failing arm red on 8/8 surfaces before; new tests 100/100 repeat, 100/100 at 4 workers; rail test red on old (scrollTop
34/133), 20/20 repeat, 10/10 load; whole quick-scroll.spec green on desktop, gecko, mobile, *-touch, webkit-tablet/phone.
Before/after shots in .scratch/quickscroll/ (sent to the owner). Owner's words via the desk brief, 2026-12-18 03:47 UTC.

## Open questions
None.

## Next steps, in order
1. **P1 · history check at 87c507a31**
   - why: the owner says it "used to work"; the brief asks for a real-browser measure there
   - where: worktree /home/user/lat-87c (own npm ci), shots.cjs in the scratchpad
   - done when: offsets measured at 1440 for both editors and written into the PR body
   - evidence: the measured numbers
   - verify: rerun shots.cjs against that build
2. **P1 · open PR, drive CI green, raise loop, 🚦 card, report to the desk**
   - why: CLAUDE.md default operating mode
   - where: this branch
   - done when: card posted, desk told `card ready`
   - evidence: the PR
   - verify: npm run queue:precheck

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
