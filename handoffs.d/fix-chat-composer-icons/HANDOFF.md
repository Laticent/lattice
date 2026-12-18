---
title: 💬 Studio Chat Input Audit
owner: James Tiberius Kirk · session_015KSkL8FBi3wa9xMUhmYYJt
branch: fix/chat-composer-icons
pr: none yet
role: worker
desk: none
tags: []
line: studio-chat-input
state: working
updated: 2026-12-18T04:42:50Z
budget: 0 agent runs (Opus)
goal: chat box icons match the Studio's
waits_on: none
unblocks: none
---

## Where it stands
PR 3 of 3 (item 3). Composer bar on ui/button + ui/tooltip, 4px gaps, 18px icons; Send overflow fixed on-path.
chat-composer-bar.spec.ts: failing arm on main (Send 24px out at 1440), 18/18 repeat, 12/12 under load.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive this PR green, post its card**
   - why: the owner's icon ask
   - where: fix/chat-composer-icons
   - done when: CI green, card posted
   - evidence: before/after sheets sent to the owner
   - verify: npm run queue:precheck

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
