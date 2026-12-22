---
title: Vocabulary rename
owner: John Luke Picard · session_01DPMMjHoaWSqJe1QeSnjuRd
branch: claude/quirky-heisenberg-jrt9mx
pr: 4403
role: worker
desk: none
tags:
  - area:vocabulary
line: vocabulary-rename
state: working
updated: 2026-12-22T05:47:47Z
budget: 6 agent runs (Opus)
goal: Vocabulary rename R1–R10 (plan 2026-12-16-vocabulary-rename.md)
waits_on: none
unblocks: none
---

## Where it stands
R1–R6 are committed on PR #4403. R6 (`preset:` → `theme:`, deck facts, palette package
kind, built-in finish) went through two checker rounds; the player host golden is
re-blessed for the fixture's `palette:` key. Next is R7.

## Open questions
None with the owner. The word for the whole look stays `theme` (event e8d63337).

## Next steps, in order
1. **P1 · R7 backdrop → finish axes (rename-vocabulary: keep, the old key)**
   - why: `backdrop:` is one axis of finish
   - where: plan §3.3; makeRegister
   - done when: all gates and `--check` R2–R7 are clean
   - evidence: pixel check against R6
   - verify: one `checker` review, then commit signed picard and push
2. **P2 · R8 `lib/layouts` → `lib/layouts`**, manifest fields, routes with redirects
3. **P3 · R9 prose, one changeset, release notes**
4. **P4 · R10 CI `--check` step and evidence**, then the decision card and labels rename

## Gotchas met
- Pre-commit runs the affected unit tests (~14 min): run commits in the background.
- After a main merge, run `npm ci` in the root and in docs (stale markdown-it broke tests).
- The regex census refuses new regex literals in `lib/**` without a verdict, and refuses backreferences.

## Do not
- Push to a branch another session holds (HARD RULE #31).
