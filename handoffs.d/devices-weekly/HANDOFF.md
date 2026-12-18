---
title: 📱 Devices Desk
owner: James Tiberius Kirk · session_015KSkL7mTqwaAwpSgEgK1YC
branch: claude/devices-weekly
pr: 4232
role: worker
desk: none
tags:
  - desk:devices
  - ui:pinned
  - pr:4232
line: devices-weekly
state: working
updated: 2026-12-18T03:29:25Z
budget: 0 agent runs (Opus)
goal: PR 4232 green at VERY HIGH, or a clear hold reason on its card
waits_on: owner — OK to dispatch the two iOS present suites on main (asked through the command center)
unblocks: PR 4016 (the Fill Stage takeover merges main in after PR 4232 lands)
---

## Where it stands
Taken over from session_01DPMMjGZiJmSMAL5RfixkNo by the owner's word, relayed and checked at its source: "take over #4232"
(command center session_015KSkL7f7bUhYBtWr8PkWBd, event 2144545a-c39a-480a-93ad-2dd1acfaa8dc). Claim commit 9c86957.
#4232 parked as a draft for the takeover (`npm run pr:ready -- 4232` before the merge ask).

The one red, `ios-safari-present-landscape-iphone`, is not a first-load flake, as the 12-15 card says. In both reds
(run 49416086626 at c08a2c8 and run 49616223933 at 095b893) the stall is the reload right after the 24 MB deck import:
`POST /url` 408 after 180 s, with importMs recorded (2,389 and 1,298 ms). It passed once, at e7256e2 (run 49535554041,
import 7,009 ms). Boot and Safari launch were normal on both reds, so it is not the starved runner of
`followups.d/3304-p2-ios-sim-flakes.md`. This PR's code does not reach the probe (its run.mjs diff only adds the journeys
probe). On Linux Playwright WebKit, main reloads after the import in about 200 ms, 3 of 3.

Lead: `latticePresentImport` (docs/scripts/ios-safari/present-memory-probe.js) resolves when the preview shows the title,
not when the deck is stored, and run.mjs reloads at once, so the reload may land while the Studio still writes the photos.

## Open questions
- Owner (via the command center, asked 2026-12-18 ~03:26 UTC): dispatch `ios-safari-present-landscape-iphone` and
  `ios-safari-present-memory-iphone` on main (2 macOS jobs, about 30 runner minutes)?

## Next steps, in order
1. **P1 · Settle the landscape red's root on a real simulator run**
   - why: #4232's card holds on it; #33 says fix it at its root
   - where: platform-suites.yml dispatch on main, once the owner says yes
   - done when: main is green or red on both suites
   - evidence: the two job logs
   - verify: green on main → the probe race: fix the probe on its own branch from main (wait for the stored deck
     before reloading), rerun landscape on #4232; red on main → a Studio stall, to the flake desk with the repro
2. **P2 · Correct and regrade the card on #4232**
   - why: the card names the wrong step and the wrong cause
   - where: PR #4232
   - done when: a checker grades the current head; the card says what the red is and who owns it
   - evidence: the card comment
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
- `baton take --relay` counts a menu pick only when the option's LABEL is the command; the 03:12 "Start devices desk"
  pick did not free the branch. The owner's 03:25 pick, labeled "take over #4232", did.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Re-run the landscape suite on #4232 to get green (#33): find the root first.
