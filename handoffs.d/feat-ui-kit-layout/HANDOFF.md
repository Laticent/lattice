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
updated: 2026-12-20T17:15:12Z
budget: "1 agent run of 2 (Opus): checker a9a9366466371a1fd reviewed the plan; it also reviews the code and grades the card"
goal: "ui-kit S3: reset, layout primitives, Phones, inbox round 1"
waits_on: "#4378 for items 6, 7, 9 (manifests, SKILL.md, inbox)"
unblocks: S4
---

## Where it stands
Item 1 done (ebeae72-ish, amended): the reset and `docs/e2e/lx-ui-reset.spec.ts`. Claim 2 proven on production
builds: 36 shots, 12,748 boxes, 0 box changes. Scripts live in the session scratchpad (shots.mjs, cmp.mjs).

## Open questions
None.

## Next steps, in order
1. **P1 · Stack row props, Grid, Container**
   - why: claims 3 and 4
   - where: ui/stack, grid, container
   - done when: vitest pins each with failing arms
   - evidence: vitest output
   - verify: `cd docs && npx vitest run src/components/ui/`
2. **P2 · Kit margins to gap or padding**
   - why: claim 5 (command, help-tip, table)
3. **P3 · After #4378: manifests, SKILL.md, inbox**
   - why: claims 6, 7, 9
   - where: merge main, then `npm run build`

## Gotchas met
- Dev-server shots are not comparable before/after: JetBrains Mono uses `font-display: optional`, and load timing picks
  the sandbox's installed copy or the webfont. Compare production builds (`npm run build:e2e`, `preview:e2e`).
- The Astro dev toolbar intercepts taps at 390px in dev; hide it.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Touch dialog, dropdown-menu, select, sheet, popover, tooltip, panel, persistent-surface (#4379, S4).
- Stack on #4378's branch (#17).
