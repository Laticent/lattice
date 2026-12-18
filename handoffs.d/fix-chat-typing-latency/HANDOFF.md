---
title: 💬 Studio Chat Input Audit
owner: James Tiberius Kirk · session_015KSkL8FBi3wa9xMUhmYYJt
branch: fix/chat-typing-latency
pr: none yet
role: worker
desk: none
tags: []
line: fix-chat-typing-latency
state: working
updated: 2026-12-18T03:54:36Z
budget: 0 agent runs (Opus)
goal: chat typing stays fast after hundreds of messages, a test guards it, and the chat icons match the Studio
waits_on: none
unblocks: none
---

## Where it stands
PR 1 of 3 (this branch): root cause found and fixed. Every keystroke re-rendered every past turn (each change card re-ran
reconcile against the deck), and the / menu's reset effect doubled the panel render. Fix: memoized TranscriptTurn +
derived slash state. Script per keystroke at 40 card turns, 4x throttle: 48.1 ms -> 9.3 ms. Guard:
studio.chat-typing-cost.test.tsx (failing arm on main: 680 card renders, 34 commits / 17 keys). Chat + / e2e 50/50.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive PR 1 green and post its card**
   - why: the owner's typing slowdown
   - where: fix/chat-typing-latency
   - done when: CI green, card posted
   - evidence: before/after table in the PR body
   - verify: npm run queue:precheck
2. **P2 · Icons PR (item 3)**: Tip + Button ghost icon-sm on the composer bar; screenshots 1440/820/390 light+dark.
   - where: a new branch from main, fix/chat-composer-icons
3. **P3 · Stress guard PR (item 2)**: the e2e stress (scratchpad chat-typing-stress.spec.ts) as an @perf spec; cut from main after PR 1 merges (it fails on main without the fix).

## Gotchas met
- Headless keystroke wall time is frame-bound (17 ms): measure Performance.getMetrics ScriptDuration per key at 4x throttle instead.
- The store caps a thread at 60 messages (CHAT_CAP), so DOM and cost plateau at ~30 card turns.

## Do not
- Push to a branch another session holds (HARD RULE #31).
