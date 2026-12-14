---
title: 🦊 Studio · last Firefox console line
owner: John Luke Picard · session_01DPMMjHrMCnVYDjT3qmPXVB
branch: fix/gecko-preview-forced-layout
pr: 4201
role: worker
desk: none
tags: []
line: fix-gecko-preview-forced-layout
state: working
updated: 2026-12-14T12:54:56Z
budget: 0 agent runs (Opus)
goal: end the Firefox forced-layout console line
waits_on: "owner answer on the #4201 decision card; #4194 merging"
unblocks: none
---

## Where it stands
Root cause found: Gecko Bug 2087325 (fixed in Firefox 161). A parent ResizeObserver makes Firefox 160 and earlier force-start layout in a loading subframe. Decision note committed; draft PR #4201; ❓ card posted (issuecomment-7699522430).

## Open questions
- Limit #4194's allowance to Firefox 160 and earlier (recommended), upgrade Playwright to 1.66.0, or work around it in the Studio.

## Next steps, in order
1. **P1 · Act on the owner's answer once #4194 merges**
   - why: the allowance is on #4194's branch
   - where: docs/e2e/console-quiet.spec.ts
   - done when: no allowance on Firefox 161+
   - evidence: the 2026-12-14 decision note
   - verify: the console-quiet gecko run

## Gotchas met
- Playwright 1.65.2 drives Firefox 162 (build 1586, from `npx playwright-core@1.66.0 install firefox`) through `launchOptions.executablePath`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
