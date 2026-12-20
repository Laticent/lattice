---
title: 🗄️ Storage B1 · boot cache per tab
owner: unsigned (LATTICE_ACTOR not set) · session_01DPMMjDx9bVLA3RXqUByJDN
branch: claude/boot-cache-per-deck
pr: 4381
role: worker
desk: none
tags:
  - area:studio
  - desk:storage
  - line:storage-vault
  - plan:issue-3581
line: storage-vault
state: working
updated: 2026-12-20T15:23:42Z
budget: 1 checker agent (Opus), which also grades
goal: PR 4381 green with a card on its current head, then card ready to the command center
waits_on: none
unblocks: none
---

## Where it stands
- Taken over by the owner's relayed word (command center session_01DPMMjHboqSrg81guj7AHeg, event 44afda4b-f5bb-41f7-aabe-fdd3b8e64d9a: "take over #4394 and #4016 and #4381"); claim 4c57a51.
- main merged in at ae1e17d (one conflict in studio-store.ts shelfInternals: kept both sides).
- Route bytes re-measured against current main: studio eagerJsGz +691 (studio-store alone), declared in docs/route-budget.d/4381-boot-cache-per-tab.md; the gate passes locally.
- The new Chromium frozen-tab e2e passed 4/4 on the fix under kirk; its #34 bar is still owed.
- The old card (HIGH) names 30574054, so it is void. PR parked as a draft.

## Open questions
None.

## Next steps, in order
1. **P1 · the #34 bar on the current head**
   - why: the raise round is unproven until it holds
   - where: docs/e2e/boot-cache-per-tab.spec.ts, grep "frozen mid-save"
   - done when: 10x alone, 5x under load; whole spec on 3 engines
   - evidence: run logs in the PR body; CI green on the head
   - verify: npm run build:e2e, then playwright with --retries=0
2. **P1 · close, regrade, card**
   - why: HARD RULE 28; the handoff folder goes first
   - where: .scratch/card-4381.yml (rebuild it if gone); one checker grades
   - done when: card posted; "card ready #4381 sha" sent to @parent
   - evidence: the card on 4381
   - verify: npm run queue:precheck exits 0

## Gotchas met
- **A ready PR's push builds nothing.** Add the ci:run label right after every push.
- **A frozen page wakes to unload.** Chromium runs a frozen page's queued storage event when it unloads, so reloading the frozen page tests the wrong path. Restore a fresh page from the copied sessionStorage instead.
- **Headless Chromium never hides a page.** Model a hide by dispatching visibilitychange with visibilityState returning hidden.
- **Route bytes.** CI measures against current main; declare its figure (docs/scripts/measure-route-base.sh reproduces it locally).
- **regex-census-recheck needs recheck.** A merge from main stages tools/regex-census.json; run npm ci --prefix tools/recheck --omit=optional --ignore-scripts.
- **A merge from main leaves dist/ stale.** Run npm run build before committing it, or the unit suite fails on dist/styles.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge or arm auto-merge; talk only to @parent.
