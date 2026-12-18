---
title: "🛡️ Desktop: Tauri 2.12 + current updater (clears zip advisories)"
owner: James Tiberius Kirk · session_015KSkL58zK9YdzdkT7Mu1Q7
branch: ci/desktop-build-native
pr: 4321
role: worker
desk: none
tags:
  - config:session-created
  - desk:security
  - origin:desk-security
line: desktop-native-ci
state: working
updated: 2026-12-18T14:30:18Z
budget: 1 agent run (Opus)
goal: CI builds the desktop app on macOS and Windows
waits_on: none
unblocks: "#4299 proven on macOS and Windows"
---

## Where it stands
Pushed; throwaway #4320 runs the legs on Tauri 2.12.

## Owner answers
- event 38b5ea5a-62a2-84b3-b50e-7bea1ae589c4 (via command center, relayed by desk:security): "raise 4299"
- event 676bdc2c-a788-455b-905d-d43a20549b24 (via command center, relayed by desk:security): "Yes, add it". Approved for the exact job described: an advisory `desktop-build-native` matrix on macos-26 and windows-2025, `cargo test --locked`, triggered only by `desktop/**`, outside the `ci` gate and skipped in the merge queue.

## Open questions
None.

## Next steps, in order
1. **P1 · Prove both legs on #4320**
   - why: the filter skips this PR, so the legs need a desktop/ run
   - where: throwaway PR #4320 (this branch + #4299)
   - done when: both legs are green there
   - evidence: the two job links in this PR's body
   - verify: list #4320's check runs

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
