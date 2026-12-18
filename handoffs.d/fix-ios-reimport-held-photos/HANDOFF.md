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
updated: 2026-12-18T18:59:36Z
budget: 0 agent runs (Opus)
goal: the 4K re-import finishes on iPhone, fixed at the root
waits_on: "#4296 on main"
unblocks: a fully green present-memory suite
---

## Where it stands
- Cause (device + off-device repro): a readwrite on the vault index's `meta` that an iOS page started as it hid
  (promotion's nextSeq, deviceId's metaOnce) never finished; the next page's vault open waits on `getMeta` behind it.
- A′+4 built (event 260d038e): metaOnce reads first (6ad624b..16e6dd3); hidden pages promote nothing; Drive holds
  its push on hide until return; armed push/poll start nothing once no tab is visible (38326ce).
- Checkers: metaOnce, no defect. Overall, round 4 refuted (H1–H5), round 5 confirmed H1–H5 fixed; R1 wording and R2/R3
  fixed after it with failing arms. Review loop closed at the cap.
- Linux: vitest 5793/5793; e2e drive-sync-live, drive-sync, deck-vault, typed-text-invariant 42/42 (desktop,
  webkit-phone); same-profile arm0→arm1 green in persistent WebKit. iOS: UNVERIFIED until the one device job.
- Next: tell the devices desk, ONE present-memory job; red → 🧱 line, no more jobs; green → card.

## Open questions
None.

## Owner answers
- 2026-12-18, event 7ff52165-8af3-42f7-b5eb-844814f4b608 (relayed by the 🧪 Flake Desk): "Yes, one job (Recommended)". One present-memory macOS job on #4314, after #4296 merges. Another needs the owner again.

- 2026-12-18, event f5b8dfcd-975c-4f44-bbe9-af2b01a8b350 (command center): "Yes, one job (Recommended)". ONE more present-memory job on #4314 at fc26af5, to name the step inside listMedia the 4K re-import hangs on. Diagnosis only; then the root-cause fix. No further runs without asking. Run 50324182812.

- 2026-12-18, event 751e7056-7e8f-49bd-a82a-00c45db57f6c (command center): "Yes, one job (Recommended)". ONE more present-memory job on #4314 at c63a73f, to name which unbounded await in the vault open hangs. The last diagnosis; the next job proves the fix. No more runs without asking. Run 50333614435.

- 2026-12-18, event a1e178b4-9737-4c11-9e00-5986a680509b (command center): picked "A: send on next open": move only `promote` (deck-shelf-io) from page-hide to page-show; typing saves as today; with Drive on, a closing tab's last pending edits reach Drive on the next Studio open, not on leave (knowingly changes #4203's "sent on leave"). Failing-arm test, every doc and test stating "sent on leave" updated with a dated note, ONE device job (present-memory) to prove arm 1 or name a second holder (then stop, 🧱 line, no further job), one checker, then `card ready`.

- 2026-12-18, event 260d038e-c9df-4e9d-9609-81b2288d53e9 (command center), REPLACES a1e178b4 (that "A" answered the option round 3 refuted): "A′+4: fix everyone (Rec.)". Build A′: (1) metaOnce reads first, writes only when missing; (2) warm the device setup at boot while visible; (3) no promotion while hidden, run on return; plus (4) hold Drive's flush on hide until return. Changes #4203's "sent on leave": docs and tests updated with a dated note citing this event. Failing-arm test first; (1) touches lib/vault and gets its own checker. Then ONE present-memory device job; if it stays red, a 🧱 line and no more jobs. One checker, then card ready.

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
