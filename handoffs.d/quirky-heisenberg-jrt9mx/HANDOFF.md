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
updated: 2026-12-21T02:15:00Z
budget: 6 agent runs (Opus)
goal: Vocabulary rename R1–R10 (plan 2026-12-16-vocabulary-rename.md)
waits_on: none
unblocks: none
---

## Where it stands
R1–R5 are pushed to PR #4403 (head e94a3f4c, merged with main, mergeable, draft).
R6 (`preset:` → `theme:`, deck facts, palette package kind) is in progress in the
working tree with an agent. It is not committed, because the tree is mid-change.
The plan's §6.3 (the owner's R6 decisions) is also uncommitted in the tree.

## Open questions
None with the owner. The word for the whole look stays `theme` (event e8d63337).

## Next steps, in order
1. **P1 · R6 preset → theme**
   - why: the whole look's key becomes `theme:`
   - where: the R6 brief (scratchpad r6-brief.md); plan §6.3
   - done when: all gates and `--check` R2–R6 are clean
   - evidence: pixel check shows renders identical to R5
   - verify: one `checker` review, then commit signed picard and push
2. **P2 · R7 backdrop → finish axes** (makeRegister)
3. **P3 · R8 `lib/components` → `lib/layouts`**, manifest fields, routes with redirects
4. **P4 · R9 prose, one changeset, release notes**
5. **P5 · R10 CI `--check` step and evidence**, then the decision card and labels rename

## Gotchas met
- Pre-commit runs the affected unit tests (~14 min): run commits in the background.
- After a main merge, run `npm ci` in the root and in docs (stale markdown-it broke tests).
- The regex census refuses new regex literals in `lib/**` without a verdict, and refuses backreferences.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Commit the half-done R6 tree.
