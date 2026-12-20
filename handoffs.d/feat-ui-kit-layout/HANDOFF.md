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
- Item 1, the reset: committed, but it MOVES the Studio (census on the PR): inspector notes lose 11px,
  Coach/Live/Library/Reader intros lose 10 to 13px. Decision card posted on the PR; asked the command
  center (`ask #4402`). Recommendation: the kit only, for now. Hold until answered.
- Item 2, Stack/Grid/Container: done, with tests and failing arms.
- Item 3, kit margins: done (command, help-tip, table), with before/after measurements. KIT_MARGINS
  shrinks once #4378 merges.

## Open questions
- Reset scope: the whole site, or the kit only for now (card on #4402).

## Next steps, in order
1. **P1 · Apply the owner's reset answer**
   - why: claims 1 and 2
   - where: styles/tailwind.css, e2e/lx-ui-reset.spec.ts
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
