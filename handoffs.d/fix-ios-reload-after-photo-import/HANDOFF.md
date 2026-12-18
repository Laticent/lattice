---
title: 🧪 iOS reload stall after a photo import
owner: James Tiberius Kirk · session_015KSkL4upoKG32AzMUrf642
branch: fix/ios-reload-after-photo-import
pr: 4296
role: worker
desk: none
tags:
  - line:flake
  - area:site
line: fix-ios-reload-after-photo-import
state: working
updated: 2026-12-18T11:09:29Z
budget: 1 agent run (Opus); 6 macOS jobs (5 spent, 1 owner-approved)
goal: the Studio reload after a 4K photo import completes in real iOS Safari, fixed at the root
waits_on: none
unblocks: null
---

## Where it stands
- Cause found and fixed: sw.js `put()` listed the whole cache on every put. A fresh profile's ~417 first-visit puts
  queued ~417 listings in WebKit, and the reload's cache-first matches waited behind them (83 s measured). Fix: one
  sweep per burst of puts (ba6f001, c21285f). Unit: failing arm on the old sw.js, 30/30 alone, 30/30 under load.
- iPhone Simulator: present-landscape green 1/1, present-memory arm 0 green 2/2 (jobs 3, 4, 5).
- Open: present-memory arm 1 (4K import in the same profile right after a green arm 0) red 2/2. Is it mine, or
  older code hidden since 11-27 (only arm 1 takes restoreMedia's "name already held" path, on #3582's vault reads)?
  Job 6 settles it.

## Open questions
None.

## Owner answers
- 2026-12-18, event 254d061b-d243-4abc-a7cf-d1cad3117125 (relayed by the 🧪 Flake Desk): "Run one more job (Recommended)". One more macOS job, the 6th: the old-sw.js A/B. A 7th needs the owner again.

## Next steps, in order
1. **P1 · Job 6: arm 1 under the old service worker**
   - why: settles whether arm 1's red is this fix's or older
   - where: a scratch branch off this one with docs/public/sw.js from main, arm 0 draining the cache backlog before its reload
   - done when: arm 1's result under the old worker is read, with the 146cf22 readings
   - evidence: the suite run and its artifact
   - verify: arm 0 green (backlog drained), arm 1's import readings in the log
2. **P2 · Act on job 6**
   - why: red under the old worker means older bug, so #4296 goes to a card and arm 1 goes to the Flake Desk as its own flake; green means this fix caused it, so fix it before any card
   - where: #4296
   - done when: the card is posted, or the fix lands
   - evidence: the job 6 run
   - verify: the Flake Desk has the outcome

## Gotchas met
- A Studio reload right after a first visit never fires `load` in Safari (engineering/gotchas/browser-engine.md).
- Probe diagnostics that read Cache Storage before the reload wait out the backlog, and pass for the wrong reason.
- WebKit's resource-timing buffer holds 250 entries; a "pending" list from a full buffer means nothing.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Start a 7th macOS job without the owner's word through the Flake Desk.
