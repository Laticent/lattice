---
title: "🧪 Flake fix: iPhone chat-storage suite never names its deck"
owner: unsigned (LATTICE_ACTOR not set) · session_01DPMMjEDd25TpvDX1tNUSFG
branch: fix/ios-chat-storage-boot-pointer
pr: 4422
role: worker
desk: none
tags:
  - claim:test:ios-safari-chat-storage-iphone
  - origin:desk-flaky
line: fix-ios-chat-storage-boot-pointer
state: working
updated: 2026-12-21T02:08:21Z
budget: 0 agent runs (Opus)
goal: find and fix at the root why ios-safari-chat-storage-iphone never sees lattice-studio-active (main 799d3b0, run 50706085020)
waits_on: warm harness run 50711851629 on
unblocks: the flake desk (session_01DPMMjFe7C6zbE4qbR8qAgG)
---

## Where it stands
- Main red screenshot: the Studio hydrated (rail chips parsed), preview never painted, no `lattice-studio-active`.
- #4417's red commits (0eec136..fac59bf) are chat-only; #4381 and #4409 are not in #4417's base d3b8e0e. One shared cause, likely intermittent.
- Linux WebKit iPhone-size passes: the pointer is written by StudioShell's focus effect (`focusChunk >= 0`, StudioShell.tsx ~2949) after the mount `goToChunk` (origin `restore`).
- d7ca4e76 adds the probe's boot-state detail and a TEMPORARY `__latticeBootProbe` hook in StudioShell.tsx. The hook must go before ready.

## Open questions
None for the owner yet.

## Next steps, in order
1. **P1 · read the boot state on the iPhone simulator**
   - why: says whether the hub focus stays -1, writes are held, or the view is empty at mount
   - where: `/harness suite ios-safari-chat-storage-iphone` on #4422
   - done when: a red run's step detail shows `boot.renders`
   - evidence: the harness reply on #4422
   - verify: read the step detail
2. **P1 · fix at the root, remove the hook, prove it (failing arm + repeat green on the simulator)**

## Gotchas met
- The clone is shallow; `git fetch --shallow-since=2026-12-10 origin main` for blame.
- Linux WebKit is not preinstalled: `cd docs && npx playwright install --with-deps webkit`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Ship the `__latticeBootProbe` hook.
