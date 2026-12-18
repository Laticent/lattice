---
title: 🧪 iOS 4K re-import stall
owner: James Tiberius Kirk · session_015KSkL4upoKG32AzMUrf642
branch: fix/ios-reimport-held-photos
pr: 4314
role: worker
desk: none
tags:
  - line:flake
  - area:studio
line: ios-reimport-stall
state: working
checkpoint: 25% (kirk)
updated: 2026-12-18T15:14:56Z
budget: 0 agent runs (Opus)
goal: the 4K re-import finishes on iPhone, fixed at the root
waits_on: "#4296 on main"
unblocks: a fully green present-memory suite
---

## Where it stands
- Device run 50314598424 (owner-approved): arm 1's import stops at `library`: restoreMedia's `await listMedia()`
  never settles (stages: start reader read photos library, then nothing for 150 s).
- Lead (source, unproven): a vault read of arm 0's unverified photos waits on the origin-wide VAULT_LOCK.
- The probe's timeout now also prints navigator.locks.query() (held and waiting), and listMedia marks rows, vault-code,
  vault-open and read:k. Off-device: a held VAULT_LOCK does not stall it; Linux WebKit never bfcaches the Studio.

## Open questions
None.

## Owner answers
- 2026-12-18, event 7ff52165-8af3-42f7-b5eb-844814f4b608 (relayed by the 🧪 Flake Desk): "Yes, one job (Recommended)". One present-memory macOS job on #4314, after #4296 merges. Another needs the owner again.

- 2026-12-18, event f5b8dfcd-975c-4f44-bbe9-af2b01a8b350 (command center): "Yes, one job (Recommended)". ONE more present-memory job on #4314 at fc26af5, to name the step inside listMedia the 4K re-import hangs on. Diagnosis only; then the root-cause fix. No further runs without asking. Run 50324182812.

## Next steps, in order
1. **P1 · Locks at the stall, on device**
   - why: says if a vault lock blocks the read
   - where: present-memory suite on #4314
   - done when: held and waiting locks are read
   - evidence: the suite run's log
   - verify: needs the owner's word first
2. **P2 · Fix at the root**
   - why: the import must finish on iPhone
   - where: the vault read or lock holder
   - done when: arm 1 green on device
   - evidence: a device run after the fix
   - verify: arms 0 and 2 stay green

## Gotchas met
- Playwright's default WebKit refuses OPFS; a persistent profile gets it.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Start a second macOS job without the owner's word.
