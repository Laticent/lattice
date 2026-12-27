---
title: ⚡ Perf 4 · no freeze after the phone looks ready
owner: John Luke Picard · session_01DPMMjGLBTmWsesgi1YNRFp
branch: fix/studio-phone-ready-freeze
pr: 4592
role: worker
desk: none
tags:
  - pr:4592
  - area:studio
  - desk:optimize
  - line:perf-phone-freeze
  - plan:issue-4591
line: perf-phone-freeze
state: working
checkpoint: 25% (picard)
updated: 2026-12-27T20:15:13Z
budget: 2 agent runs (Opus)
goal: Once the Studio looks ready on a phone, taps work; the main-thread block just after ready is gone
waits_on: 1.0.0 release (merging only)
unblocks: Perf 3 (#4604) in the landing order of issue 4591
---

## Where it stands
The fix is built and pushed on draft PR #4592. An independent checker graded it MEDIUM at `c62e3490`; its findings are fixed in `aa0970d3`, and the timing was measured again on that build (decision note §5). Local lint, build:check, docs unit and engine unit tests passed on `aa0970d3`; the browser, smoke and render tiers are still running. No second grade and no card yet. The long-deck line of work has no prototype and no branch yet.

## Open questions
None.

## Next steps, in order
1. **P1 · Finish the local gates and get the second grade**
   - why: CI skips drafts, so these runs are the only gate evidence
   - where: PR #4592; the gate queue is lint, build:check, docs unit, unit, e2e (compose, pane-sync, instant-shell), smoke, test:integration:pr
   - done when: every gate is green on the head and the checker has graded the fix
   - evidence: counts in the PR's Tests section
   - verify: rerun the gate named in the PR body
2. **P1 · Post the card, then hold**
   - why: the owner merges from the command center, only after 1.0.0
   - where: PR #4592, `npm run card`
   - done when: the card is on the current head with the iPhone steps under YOUR STEPS
   - evidence: the card comment
   - verify: `npm run queue:precheck`
3. **P2 · Long decks: prototype and list of what must survive**
   - why: opening Compose still costs 0.5 to 0.8 s at 40 slides on the emulated phone, and grows with the deck
   - where: a new branch from main; option A is `content-visibility:auto`, option B fills a slide's inside only when it comes near
   - done when: the desk has the prototype numbers and the list (find, select-all, copy across slides, undo, caret, spell check, screen readers, scroll position)
   - evidence: before and after at 40 and 120 slides
   - verify: the desk agrees before the build starts
4. **P2 · After 1.0.0: rebase and rerun the proof**
   - why: the numbers are against `2b990f84`
   - where: this branch; expect a small conflict with #4604 in ComposeView.tsx and StudioShell.tsx
   - done when: the proof plan is green on the rebased head
   - evidence: a fresh card
   - verify: `npm run queue:precheck`

## Gotchas met
- CI never builds a draft, even with the `ci:run` label.
- Inside a ResizeObserver callback, observing an element no deeper than the one just delivered raises a window error that Playwright's `pageerror` does not see.
- serve-h2 caches files in memory: restart it after a rebuild.
- A cold Next tap 0.4 s after ready splits in two groups, so its median says little.

## Do not
- Merge, arm auto-merge or mark the PR ready before 1.0.0 and the owner's own word.
- Move the freeze to the first Edit tap.
- Push to a branch another session holds (HARD RULE #31).

## Unverified
- A real iPhone: every phone number is emulated Chromium.
