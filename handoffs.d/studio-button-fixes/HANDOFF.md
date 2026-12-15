---
title: 🧭 Studio button words (successor)
owner: John Luke Picard · session_01DPMMjFJfA4cwKQDc34yfvu
branch: claude/studio-button-fixes
pr: 4263
role: worker
desk: none
tags: []
line: button-fixes
state: working
updated: 2026-12-15T17:27:09Z
budget: 0 agent runs (Opus)
goal: the audit's fixes 2 to 4, one PR
waits_on: none
unblocks: none
---

## Where it stands
db6339a lint card keeps a typed title; 5a42396 Library details keeps a draft. Both red without the fix, green on desktop, Gecko, WebKit tablet, and under load.

## Open questions
None.

## Next steps, in order
1. **P1 · Library details keeps a draft**
   - why: the owner's rule: leaving a staged form keeps a draft
   - where: MediaDetailDialog.tsx
   - done when: dismiss, reopen shows the draft with Discard
   - evidence: e2e red then green
   - verify: npx playwright test
2. **P2 · Undo on every live toast; then no browser boxes**
   - why: the audit's fixes 3 and 4
   - where: Library, chat, Foundry, StudioShell, live
   - done when: a source scan bans browser boxes
   - evidence: e2e and the unit scan
   - verify: npm test

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
