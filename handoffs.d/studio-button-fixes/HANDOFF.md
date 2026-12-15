---
title: 🧭 Studio button words (successor)
owner: John Luke Picard · session_01DPMMjFJfA4cwKQDc34yfvu
branch: claude/studio-button-fixes
pr: none yet
role: worker
desk: none
tags: []
line: button-fixes
state: working
updated: 2026-12-15T15:30:11Z
budget: 0 agent runs (Opus)
goal: the audit's fixes 2 to 4, one PR
waits_on: none
unblocks: none
---

## Where it stands
db6339a: the lint card keeps a typed title (unit 7/7, e2e desktop+gecko+webkit-tablet, 12/12 under load, red without the fix).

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
   - where: Library.tsx, MastroChat.tsx, ChangeCard.tsx, Foundry.tsx, StudioShell.tsx, live-controller.ts
   - done when: a source-scan test bans window.confirm/prompt and OK/Yes/Sure?
   - evidence: e2e and the unit scan
   - verify: npm test

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
