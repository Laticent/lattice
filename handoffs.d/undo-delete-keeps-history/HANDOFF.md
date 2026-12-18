---
title: 🗄️ Storage F1
owner: James Tiberius Kirk · session_015KSkL5NURStshXML3bnWKu
branch: claude/undo-delete-keeps-history
pr: 4318
role: worker
desk: none
tags: []
line: undo-delete-keeps-history
state: working
checkpoint: 25% (kirk)
updated: 2026-12-18T17:08:00Z
budget: 1 checker (4 rounds) of 1 checker + 1 grader (Opus)
goal: Undo of a deck delete keeps the deck whole when another device's delete arrives while the Undo is up
waits_on: none
unblocks: none
---

## Where it stands
#4318: the fix (75e11bb) plus an e2e over the fake Drive (the desk asked for the real-browser surface, #23): drive-sync-undo.spec.ts. Device A holds its Undo on a paused Playwright clock while device B deletes the deck. Arm red on main's code (files left in the Trash; no notice); both tests green on desktop. The repeat, load and WebKit/Gecko runs are in progress (scratchpad e2e-ev/). CI is green on 13b086d.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive #4318 to its card**
   - why: the desk asked for a card ready, then a merge decision
   - where: PR #4318, branch claude/undo-delete-keeps-history
   - done when: CI green on the head, the grader has graded it, `npm run card` is posted, and the desk has "card ready #4318 <sha>"
   - evidence: the PR body's arms table; logs in this session's scratchpad (p2final/)
   - verify: 1 card grader (checker), from the artifacts

## Gotchas met
- A static `@/lib/notify` import in deck-shelf-io loads sonner's CSS injection and breaks the tests that run with a stub document. Import it dynamically and destructure it in `.then`: a namespace read keeps every export (+207 B eager).
- Notices are capped at 60 characters (pre-push `build:check`, NOTICE_COPY_LIMIT).
- Eager growth on the studio route needs a docs/route-budget.d entry, measured with measure-route-base.sh.

## Do not
- Push to a branch another session holds (HARD RULE #31).
