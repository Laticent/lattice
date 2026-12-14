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
updated: 2026-12-14T12:53:11Z
budget: 0 agent runs (Opus)
goal: find and fix the Firefox forced-layout console line on the Studio preview frame
waits_on: "owner answer on the #4201 decision card; #4194 merging"
unblocks: none
---

## Where it stands
Root cause found: Gecko Bug 2087325 (fixed in Firefox 161). A parent ResizeObserver makes Firefox 160 and earlier force-start layout in a loading subframe. Decision note committed; draft PR #4201; ❓ card posted (issuecomment-7699522430).

## Open questions
- Limit #4194's allowance to Firefox 160 and earlier (recommended), upgrade Playwright to 1.66.0, or work around it in the Studio.

## Next steps, in order
1. **P1 · Act on the owner's answer once #4194 merges**
   - why: the allowance lives in #4194's docs/e2e/console-quiet.spec.ts, on its branch only
   - where: docs/e2e/console-quiet.spec.ts, followups.d/4194-p2-gecko-forced-layout-in-preview-frame.md (retire it)
   - done when: the gecko run allows no forced-layout line on Firefox 161 or newer
   - evidence: engineering/decisions/2026-12-14-gecko-forced-layout-in-preview-frame.md
   - verify: npx playwright test e2e/console-quiet.spec.ts --project=gecko (and with launchOptions.executablePath set to firefox-1586)

## Gotchas met
- Playwright 1.65.2 drives Firefox 162 (build 1586, from `npx playwright-core@1.66.0 install firefox`) through `launchOptions.executablePath`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
