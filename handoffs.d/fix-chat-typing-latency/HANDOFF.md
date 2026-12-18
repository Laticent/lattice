---
title: 💬 Studio Chat Input Audit
owner: James Tiberius Kirk · session_015KSkL8FBi3wa9xMUhmYYJt
branch: fix/chat-typing-latency
pr: 4287
role: worker
desk: none
tags: []
line: studio-chat-input
state: working
updated: 2026-12-18T05:36:52Z
budget: 0 agent runs (Opus)
goal: chat typing stays fast at any thread length, guarded
waits_on: none
unblocks: none
---

## Where it stands
PR 1 of 3 (this branch): root cause found and fixed. Every keystroke re-rendered every past turn (each change card re-ran
reconcile against the deck), and the / menu's reset effect doubled the panel render. Fix: memoized TranscriptTurn +
derived slash state. Script per keystroke at 40 card turns, 4x throttle: 48.1 ms -> 9.3 ms. Guard:
studio.chat-typing-cost.test.tsx (failing arm on main: 680 card renders, 34 commits / 17 keys). Chat e2e 211/211.
Round 1 grade MEDIUM: / state compared against the text; fixed with an edit count (SlashMenu.test.tsx). Regrade pending.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive PR 1 green and post its card**
   - why: the owner's typing slowdown
   - where: fix/chat-typing-latency
   - done when: CI green, card posted
   - evidence: before/after table in the PR body
   - verify: npm run queue:precheck
2. **P2 · Chat icons PR (item 3)**
   - why: bare, spaced-out icons; use Tip + Button icon-sm
   - where: new branch fix/chat-composer-icons
3. **P3 · Stress guard PR (item 2)**
   - why: e2e @perf guard; fails on main until PR 1 merges
   - where: from main after #4287 merges

## Gotchas met
- Headless keystroke wall time is frame-bound (17 ms): measure Performance.getMetrics ScriptDuration per key at 4x throttle instead.
- The store caps a thread at 60 messages (CHAT_CAP), so DOM and cost plateau at ~30 card turns.

## Do not
- Push to a branch another session holds (HARD RULE #31).
