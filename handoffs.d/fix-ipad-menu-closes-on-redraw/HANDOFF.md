---
title: 🧪 Flake · iPad ☰ menu closes on redraw
owner: John Luke Picard · session_01DPMMjEcMFHqYfEWkA9H1c7
branch: fix/ipad-menu-closes-on-redraw
pr: 4169
role: worker
desk: none
tags:
  - desk:flaky
  - area:studio
line: ipad-menu-redraw
state: working
checkpoint: 25% (picard)
updated: 2026-12-14T02:12:39Z
budget: 1 agent run (Opus)
goal: the ☰ menu opened during load stays open on iPad;
waits_on: "PR 4173 (shard-4 watchdog fix), then merge main and add ci:run"
unblocks: none
---

## Where it stands
- ROOT CAUSE (iPad sim, harness #1 on #4169): the menu never closes. The open waits 15-23 s for the lazy StudioMenuBody chunk behind the cold Studio boot, then opens and holds. #4153's 8 s wait (and once 30 s) gave up first.
- Prototype 65a6f3a: StudioMenuBody ships with the shell (+0.8 KB gz eager, 608.6 -> 609.4 KB; studio is over soft, so it needs a route-budget.d note). Local WebKit: menu up 80 ms after the tap vs ~600 ms lazy.
- It contradicts 2026-12-12-studio-settings-ia.md section 4 ("loads on first hover... opens only once loaded"): an owner call (SECOND FILTER).
- Probe now logs frame gaps and the chunk's timing.
- e2e `docs/e2e/menu-open-during-load.spec.ts` (desktop + @webkit-tablet): holds every script after the trigger is live. Failing arm red on the lazy build (both projects); 10/10 alone, 5/5 at --workers=4 on the fix.
- Owner asked via the Flake Desk (A eager / B placeholder / C warm early); Storage A asked about the retry removal (whichever PR merges second removes it).

- iPad sim (harness 49202447070 #1 on b308c29): eager menu focused +176 ms after the open, Library live +932 ms; lazy build was +15.7 s and once >30 s. Probe now times from the open and fails over 5 s.

- Checker (card grader, 2 rounds): HIGH on 207dc02, limited by Evidence (no real iPad); ceiling who: device: iPad Pro. Its 3 findings fixed: stale menuRun comment, 9 stray re-indents, "15 to over 30 s" wording.
- Shard 4/4 red = watchdog false kill, fix #4173 (Flake Desk). After #4173 lands: merge main in, card, `card ready #4169`.

## Open questions
None.

## Owner answers
- 2026-12-14, command center AskUserQuestion relayed by the Flake Desk (session_01DPMMjEDWKtuqbqDfKxkin2): "A: ship it with Studio (Recommended)". Ship +812 B with the route-budget.d note, update IA doc section 4, finish the iPad-sim run.
- Storage A (session_01DPMMjHo9iL3LNMmh76NSEE) agreed: whichever of #4169 / #4153 merges second removes the import-quality-probe.js retry.

## Next steps, in order
1. **P1 · Get the iPad simulator timeline**
   - why: no local engine reproduces; root cause needs the real surface
   - where: harness on #4169, PROBE=menu-open
   - done when: the timeline names what closes or withholds the menu
   - evidence: harness reply comment on #4169
   - verify: read the probe JSON steps
2. **P2 · Fix in product, failing arm, then coordinate removal of #4153's retry with desk:storage**
   - why: #33
   - where: `docs/src/components/studio/StudioShell.tsx` overflowMenu
   - done when: probe green on sim, retry removed in one PR
   - evidence: #34 trio in PR body
   - verify: harness run

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
