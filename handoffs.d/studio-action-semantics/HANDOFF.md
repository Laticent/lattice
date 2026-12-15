---
title: 🧭 Studio interaction philosophy + fix 1 (successor)
owner: John Luke Picard · session_01DPMMjFJfA4cwKQDc34yfvu
branch: claude/studio-action-semantics
pr: 4205
role: worker
desk: none
tags: []
line: studio-action-semantics
state: working
updated: 2026-12-15T13:57:37Z
budget: 0 agent runs (Opus)
goal: "#4205's audit matches the owner's #4212 Escape rule and #4150's titles, then re-card"
waits_on: none
unblocks: none
---

## Where it stands
Baton taken from the archived session_01DPMMjH8ajfeHPJKJjCpGeX. Main merged in for the Pentimento page (#4244). b821749 rewrites the Escape rule in design/editorial.md and the audit's §3 to §7, and updates the lint-card title rows for #4150. Unit tests that read these docs: 1128/1128.

## Open questions
None.

## Next steps, in order
1. **P1 · Raise round 3 and re-card**
   - why: the owner OK'd one more low-effort grader round
   - where: claude/studio-action-semantics
   - done when: a card on the current head, and `card ready #4205 <sha>` sent
   - evidence: the checker's grade on the head
   - verify: npm run card -- --check

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
