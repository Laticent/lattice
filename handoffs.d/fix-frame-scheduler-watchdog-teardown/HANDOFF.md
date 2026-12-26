---
title: "🧪 fix: frame-scheduler watchdog outlives unmount"
owner: John Luke Picard · session_01DPMMjG8vngRLZuJrWb6Lan
branch: fix/frame-scheduler-watchdog-teardown
pr: 4571
role: worker
desk: none
tags: []
line: fix-frame-scheduler-watchdog-teardown
state: working
updated: 2026-12-26T22:43:52Z
budget: 1 agent run (Opus)
goal: a live preview leaves no timer behind when it unmounts (merge-queue run 52006656654's unhandled window error)
waits_on: none
unblocks: none
---

## Where it stands
Fix e031fca2 (scheduler dispose) plus ca927c7c (Playground render epoch, from the code review's one low finding, with its own unit test and failing arm). All browser and load evidence is in the PR #4571 body. e783dea0 declares the route-budget bytes (docs-build asked for studio +48, playground +47). Next: ci:run label, CI green, the same checker grades, card.

## Open questions
None.

## Next steps, in order
1. **P1 · Finish the browser claims**
   - why: proof plan claims 3 and 4
   - where: docs/e2e preview specs; dev server under StrictMode
   - done when: specs green on 3 engines; dev-server Studio preview paints after the double mount
   - evidence: e2e log, a screenshot from the dev server
   - verify: rerun the specs
2. **P2 · Code review and card**
   - why: #28
   - where: PR #4571
   - done when: checker grades, `npm run card` posts
   - evidence: card on the PR
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
- `--isolate=false` breaks Testing Library's auto-cleanup, so pages leak and other timers show up: a harness artifact.
- A forked vitest worker exits right after its file, so the race is rare naturally; hold the page open in an afterAll to force it.

## Do not
- Push to a branch another session holds (HARD RULE #31).
