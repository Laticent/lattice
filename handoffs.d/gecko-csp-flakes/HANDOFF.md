---
title: 🧪 Flake · site-csp gecko
owner: John Luke Picard · session_01DPMMjG1aXjVvWVKNWMyiVu
branch: claude/gecko-csp-flakes
pr: 4182
role: worker
desk: none
tags:
  - flaky-test
line: gecko-csp-flakes
state: working
updated: 2026-12-14T02:17:17Z
budget: 0 agent runs (Opus)
goal: root-cause and fix the two gecko failures in docs/e2e/site-csp.spec.ts (:265, :429), with
waits_on: none
unblocks: none
---

## Where it stands
Both fixes committed and pushed on #4182 (8bc3319 :265, c5c0af6 :429), with the #34 evidence in the PR body. Waiting on CI, then the raise loop and the card.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive #4182 green, raise, card**
   - why: the flake desk wants `card ready #4182 <sha>`
   - where: PR #4182
   - done when: CI green, the card posted, `card ready` sent to the flake desk and the command center
   - evidence: the PR's checks, and the card comment
   - verify: `npm run queue:precheck`

## Gotchas met
- The docs Playwright needs Chromium 1255 for its export specs: `npx playwright install chromium` in docs/.
- `:429` fails on a full `npm run build` by design (its policy does not name localhost); run e2e on `build:e2e`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
