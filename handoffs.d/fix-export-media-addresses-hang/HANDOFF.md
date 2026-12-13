---
title: 🧪 Flake · export-media-addresses hang
owner: John Luke Picard · session_01DPMMjGdT2Y41f1mMtH9ddU
branch: fix/export-media-addresses-hang
pr: none yet
role: worker
desk: none
tags: [flaky-test, desk:flaky]
line: fix-export-media-addresses-hang
state: working
updated: 2026-12-13T20:02:33Z
budget: 1 agent run (Opus), a checker
goal: test/unit/cli/export-media-addresses.test.js cannot hang; a CLI export cannot wait on a frozen Chrome
waits_on: none
unblocks: #4147 (📦 routine session)
---

## Where it stands
Root cause found and fixed (lattice.js `closeChrome` + guarded CSS-prune calls); the test runs under `runNodeSync`.
Repro: freezing the CSS-prune Chrome made a 1-slide `.html` export take 274 s silently; now 108 s with a ⚠ line.
#34 evidence measured locally (failing arm, 5x green, 5x green beside unit shard 3/4).

## Open questions
None.

## Next steps, in order
1. **P1 · ship the PR and drive it green**
   - why: #4147 is blocked on this test
   - where: fix/export-media-addresses-hang
   - done when: CI green, card posted, merged
   - evidence: PR body #34 section
   - verify: `node --test test/unit/cli/export-media-addresses.test.js`

## Gotchas met
- SIGKILL of Chrome's main pid alone leaves its renderers holding stdio pipes; kill the group (`-pid`).

## Do not
- Push to a branch another session holds (HARD RULE #31).
