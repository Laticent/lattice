---
title: "🧪 Flake fix: iPhone chat-storage suite never names its deck"
owner: unsigned (LATTICE_ACTOR not set) · session_01DPMMjEDd25TpvDX1tNUSFG
branch: fix/sw-cold-reads-skip-writes
pr: 4425
role: worker
desk: none
tags:
  - claim:test:ios-safari-chat-storage-iphone
  - origin:desk-flaky
line: ios-chat-boot
state: working
updated: 2026-12-21T05:09:19Z
budget: 1 agent run (Opus)
goal: "sw.js: cold reads never wait behind writes"
waits_on: "owner: macOS runs for the simulator proof"
unblocks: the flake desk (session_01DPMMjFe7C6zbE4qbR8qAgG)
---

## Where it stands
- Cause on the simulator: the Studio island never hydrates on a first visit (job 156511078975, from PR 4422's diagnostics).
- Fix in sw.js (coldWrites / storedHere / forget / cachedOr), unit failing arm in sw-cold-reads.test.ts (3 cases red on main's sw.js), 8/8 green, 20/20 alone and under load.
- Browser: pwa, offline, chunk-load specs 17/17 on desktop + webkit-phone; full project matrix running.
- Plan reviewed by a low-effort checker: 8 fixes taken. Proof plan in the PR body; simulator UNVERIFIED.
- Code review (checker): 4 real findings, all fixed in 19d2ce8f (404 fallback, start-up listing, tests that can fail, changeset wording). 11/11 unit, each protected line mutation-tested; e2e 9-project rerun in progress.
- CI lint (quality ratchet) red on new test clones: fixed by a shared sw sandbox helper.
- Card graded MEDIUM by the checker (evidence: unit fake only). Listing made lazy (first miss) after its gap 3; every new line mutation-tested.
- PR 4422 (diagnostics, temporary hook) will carry the main arm and close after.

## Open questions
- Owner: macOS runs (A = 3 main + 9 fix, B = 9 fix, C = hold), relayed by the flake desk.

## Next steps, in order
1. **P1 · the macOS proof once the owner answers**
   - why: the simulator claim is UNVERIFIED until then
   - where: platform-suites dispatches
   - done when: main arm has a red; fix arm 9 green
   - evidence: run URLs on the card
   - verify: read each job's probe lines
2. **P1 · code review and card**
   - why: HARD RULE 28
   - where: PR 4425
   - done when: the card is posted and the desk is told
   - evidence: the card on the PR
   - verify: npm run card

## Gotchas met
- WebKit for Playwright is not preinstalled: cd docs && npx playwright install --with-deps webkit.
- The handoff front matter breaks on an unquoted colon or a hash.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Dispatch macOS runs before the desk relays the owner's answer.
