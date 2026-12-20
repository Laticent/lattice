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
updated: 2026-12-20T17:56:12Z
budget: "1 agent run of 2 (Opus): checker a9a9366466371a1fd reviewed the plan; it also reviews the code and grades the card"
goal: "ui-kit S3: reset, layout primitives, Phones, inbox round 1"
waits_on: "#4378 for items 6, 7, 9 (manifests, SKILL.md, inbox)"
unblocks: S4
---

## Where it stands
- Item 1, the reset: the owner chose the kit only. The block-text rule lives in ui/tokens.css (the site
  does not load it); tailwind.css keeps its Settings-only rule. The sweep is
  followups.d/4402-p1-studio-full-reset-sweep.md. Zero-diff proof needs a fresh build.
- Item 2, Stack/Grid/Container: done, with tests and failing arms.
- Item 3, kit margins: done (command, help-tip, table), with before/after measurements. KIT_MARGINS
  shrinks once #4378 merges.

## Open questions
None.

## Owner answers
- 2026-12-20, command center event 4320319b-730c-4598-99bc-debd2a6bf6de, on "where should the reset apply?": "Kit only for now (Recommended)"

## Next steps, in order
1. **P1 · Inbox round 1: score it**
   - why: claim 9; builder agent running
   - where: scratchpad inbox app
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
