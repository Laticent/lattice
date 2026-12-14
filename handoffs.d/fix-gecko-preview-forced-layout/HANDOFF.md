---
title: 🦊 Firefox console line
owner: John Luke Picard · session_01DPMMjHrMCnVYDjT3qmPXVB
branch: fix/gecko-preview-forced-layout
pr: 4201
role: worker
desk: none
tags: []
line: gecko-forced-layout
state: working
updated: 2026-12-14T13:39:26Z
budget: 0 agent runs (Opus)
goal: end the Firefox forced-layout console line
waits_on: "#4194 merging"
unblocks: none
---

## Where it stands
Root cause found: Gecko Bug 2087325 (fixed in Firefox 162). A parent ResizeObserver makes Firefox 161 and earlier force-start layout in a loading subframe. Decision note committed; draft PR #4201; ❓ card posted (issuecomment-7699522430).

## Open questions
None. Owner answered (relayed by the command center session_01DPMMjEdJoA1BcdPpUq9DMd, 2026-12-14 13:35Z): allow the line on Firefox 161 and earlier, fail on 162+; land after #4194 merges; one checker at most, effort low.

## Next steps, in order
1. **P1 · Act on the owner's answer once #4194 merges**
   - why: the allowance is on #4194's branch
   - where: docs/e2e/console-quiet.spec.ts
   - done when: no allowance on Firefox 162+
   - evidence: the 2026-12-14 decision note
   - verify: the console-quiet gecko run

## Gotchas met
- Playwright 1.65.2 drives Firefox 162 (build 1586, from `npx playwright-core@1.66.0 install firefox`) through `launchOptions.executablePath`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
