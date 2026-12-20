---
title: "🧰 UI kit S3: primitives, reset, inbox round 1"
owner: John Luke Picard · session_01DPMMjEMJP386bxXA7rQa12
branch: feat/ui-kit-layout
pr: 4402
role: worker
desk: none
tags:
  - line:ui-kit
  - plan:pr-4365
line: ui-kit
state: working
updated: 2026-12-20T20:27:06Z
budget: "1 agent run of 2 (Opus): checker a9a9366466371a1fd reviewed the plan; it also reviews the code and grades the card"
goal: "ui-kit S3: reset, layout primitives, Phones, inbox round 1"
waits_on: "#4378 for items 6, 7, 9 (manifests, SKILL.md, inbox)"
unblocks: S4
---

## Where it stands
- Items 1-4 done: kit-only reset (ui/tokens.css, owner 2026-12-20), primitives, kit margins, Phones.
- Inbox round 1 done and scored: evidence https://claude.ai/artifact/1crPyCQTrp279p3Z18vMdD; docs
  gaps folded (dd84b5a); code gaps on #4365 (comment 7891976704); command separator ARIA fixed.
- Zero site diffs proven on production builds, except the docs-page palette shortcut (an intended fix).
- docs-build on f20f69c failed the route budget (+33 command, +23 help-tip); recorded in docs/route-budget.d/4402-ui-kit-layout.md.
- Merged main for a conflict with #4379 in the kit test (queue:precheck said so).
- Next: CI green, render rows, checker grade, card.

## Open questions
None.

## Owner answers
- 2026-12-20, command center event 4320319b-730c-4598-99bc-debd2a6bf6de, on "where should the reset apply?": "Kit only for now (Recommended)"

## Next steps, in order
1. **P1 · Gates, review, card**
   - why: the merge gate
   - where: PR #4402
2. **P2 · After #4378: manifests, SKILL.md, KIT_MARGINS**
   - why: claims 5, 6, 7
   - where: merge main, then `npm run build`
3. **P3 · Inbox round 1**
   - why: claim 9
   - where: scratchpad Vite app, outside the repo

## Gotchas met
- Dev-server shots are not comparable before/after: JetBrains Mono uses `font-display: optional`, and load timing picks
  the sandbox's installed copy or the webfont. Compare production builds (`npm run build:e2e`, `preview:e2e`).
- The Astro dev toolbar intercepts taps at 390px in dev; hide it.
- On Starlight docs pages, `* { margin: 0 }` in the starlight.reset layer beats every margin utility.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Touch dialog, dropdown-menu, select, sheet, popover, tooltip, panel, persistent-surface (#4379, S4).
- Stack on #4378's branch (#17).
