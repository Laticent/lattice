---
title: 💬 Studio Chat Input Audit
owner: James Tiberius Kirk · session_015KSkL8FBi3wa9xMUhmYYJt
branch: test/chat-typing-guard
pr: 4313
role: worker
desk: none
tags: []
line: studio-chat-input
state: working
checkpoint: 25% (kirk)
updated: 2026-12-18T16:06:42Z
budget: 0 agent runs (Opus)
goal: chat typing slowdown guarded nightly
waits_on: none
unblocks: none
---

## Where it stands
Item 2 of 3. #4287 and #4298 merged. #4313: warm-median @perf guard (3x ceiling; healthy 1.0-1.3x, defect 9.6x) and the
owner's generic breach heading (tools/perf-breach-md.mjs). Graded HIGH at 2bef4ba; regrade due at the new head.

## Owner answers
- event dd79399a-ce8d-45ca-b85b-015097bf1791 (via command center): "(a) Generic heading + quote (Recommended)". In the same PR, change perf-nightly.yml's breach step to a generic heading, "A @perf ceiling was breached", and have it quote the breach lines from perf-e2e.log. Prove it with a failing arm: a forced breach has to file an issue that names the chat typing spec.

## Open questions
None.

## Next steps, in order
1. **P1 · Regrade #4313 and send its card**
   - why: the owner's last item on this line
   - where: test/chat-typing-guard
   - done when: card ready sent
   - evidence: forced breach names chat typing
   - verify: npm run queue:precheck

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
