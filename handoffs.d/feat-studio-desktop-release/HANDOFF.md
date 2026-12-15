---
title: 🖥️ Studio Desktop Release
owner: John Luke Picard · session_01DPMMjEfYjPTE8XJFBcQfiu
branch: feat/studio-desktop-release
pr: 4138
role: worker
desk: none
tags: []
line: desktop-release
state: working
updated: 2026-12-15T11:22:45Z
budget: 3 agent runs (Opus)
goal: "#4138 prints the signed-off design"
waits_on: "owner: render sign-off"
unblocks: none
---

## Where it stands
Owner rejected #4138's print renders ("looks nothing like what we designed") and said "fix it in 4138". Baton taken on that word; PR parked as a draft.
main (with #4180) merged in at be74a85c; the one conflict was an import line in PrintOptionsPanel.tsx. After the merge, the Linux 1-up Handout prints #4180's designed handout.
Design target, from the command center: https://claude.ai/artifact/684Hu7jHtELvgHZKkqC2ST (signed off 2026-12-14). #4180's export of it: https://claude.ai/artifact/5B1ZWipkXgLJGJUNhW97mY.
Owner picked A (all 12 in #4138). Built at bfdc2ff: nupLayout + notes switch; every Download is the designed PDF. Renders: https://claude.ai/artifact/AbpHsaW1ng7pLh6WtLobTj

## Open questions
- Render sign-off, and Print at 1-up without notes: (A) designed PDF in the viewer, or (B) keep the dialog. Sent 2026-12-15.

## Next steps, in order
1. **P1 · Build the designed print grid**
   - why: owner rejected the print renders
   - where: studio/export handout-layout, handout-pdf
   - done when: picked cases print the design
   - evidence: Linux print-to-PDF, light and dark
   - verify: owner signs off the renders

## Gotchas met
- The regex-census-recheck pre-commit hook needs `npm ci --prefix tools/recheck --omit=optional --ignore-scripts` first.

## Do not
- Push to a branch another session holds (HARD RULE #31).
