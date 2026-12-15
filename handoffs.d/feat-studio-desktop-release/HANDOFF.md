---
title: 🖥️ Studio Desktop Release
owner: John Luke Picard · session_01DPMMjEfYjPTE8XJFBcQfiu
branch: feat/studio-desktop-release
pr: 4138
role: worker
desk: none
tags: []
line: feat-studio-desktop-release
state: working
updated: 2026-12-15T04:42:38Z
budget: 3 agent runs (Opus)
goal: "#4138's Linux print produces the owner's signed-off print design for all 12 cases"
waits_on: "owner — scope (A) all 12 cases in #4138, or (B) ship #4138 then a 2-up/4-up PR"
unblocks: none
---

## Where it stands
Owner rejected #4138's print renders ("looks nothing like what we designed") and said "fix it in 4138". Baton taken on that word; PR parked as a draft.
main (with #4180) merged in at be74a85c; the one conflict was an import line in PrintOptionsPanel.tsx. After the merge, the Linux 1-up Handout prints #4180's designed handout.
Design target, from the command center: https://claude.ai/artifact/684Hu7jHtELvgHZKkqC2ST (signed off 2026-12-14). #4180's export of it: https://claude.ai/artifact/5B1ZWipkXgLJGJUNhW97mY.
Still off-design: 1-up, 2-up and 4-up without notes (plain slides, no title head or grid). 2-up and 4-up with notes are not built.

## Open questions
- Scope (A) or (B): sent to the command center, 2026-12-15 04:15Z.

## Next steps, in order
1. **P1 · Build the designed grid for the cases the owner picks**
   - why: the owner rejected the print renders; the signed-off design is the target
   - where: docs/src/components/studio/export/handout-layout.mjs, handout-pdf.mjs, PrintOptionsPanel.tsx
   - done when: every picked matrix case prints the design through the Linux print path
   - evidence: Linux-app print-to-PDF renders, design above output, light and dark
   - verify: the owner signs off the renders; then card

## Gotchas met
- The regex-census-recheck pre-commit hook needs `npm ci --prefix tools/recheck --omit=optional --ignore-scripts` first.

## Do not
- Push to a branch another session holds (HARD RULE #31).
