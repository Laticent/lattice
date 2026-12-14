---
title: 🧪 Flake · StudioShell.test.tsx:750 load timeout
owner: John Luke Picard · session_01DPMMjHsyvkRJssZkugm8PX
branch: fix/studioshell-deck-settings-switch-flake
pr: none yet
role: worker
desk: none
tags: []
line: fix-studioshell-deck-settings-switch-flake
state: working
checkpoint: 25% (picard)
updated: 2026-12-14T02:44:05Z
budget: 0 agent runs (Opus)
goal: StudioShell.test.tsx:750 and the three tests beside it hold well under the 20 s budget under 4-way load, with no timeout change
waits_on: Flake Desk relay of the command center's push approval
unblocks: none
---

## Where it stands
- Cause (F4): no clock wait in the test. Each click re-renders the whole 10k-line shell under React 19's dev build, so a test's cost is its click count. Under the studio folder plus 4 Chromium pages, :750 took 12.6-19.7 s (30/30 green).
- Fix committed (78f4390): :750 seeds deck B's `pagination: false` instead of two extra switches and a toggle. "deck panel opens on Basic" splits into 3 tests, "every docked pane wears the shared header" into 6 (it.each), and "an inherited view is reader-invisible" into 2.
- #34 so far: failing arm red (drop `deck.id` from `deckVisitKey`, then restored); 5/5 green alone (129/129); one loaded run with the worst at 9.1 s (before: 15.3 / 12.7 / 16.8 / 15.0 s).
- Sibling branch `perf/studio-deck-pick-one-render` (23840cd, local only): pickDeck closes the menu in the pick's commit, so 3 shell renders per pick drop to 2. Its own PR, per the desk (a1).

## Open questions
None.

## Next steps, in order
1. **P1 · Open the :750 PR**
   - why: the flake desk's claim on :750
   - where: fix/studioshell-deck-settings-switch-flake
   - done when: PR open, CI green, card posted
   - evidence: #34 table in the PR body
   - verify: npm run queue:precheck
2. **P2 · Open the pickDeck perf PR**
   - why: one shell render per deck pick fewer (desk ruling a1)
   - where: perf/studio-deck-pick-one-render
   - done when: PR open with #19 numbers and a test that fails if the menu close leaves the pick's commit
   - evidence: renders per pick 3 → 2
   - verify: CI green
3. **P3 · Backlog note: Coach state out of StudioShell (a2)**
   - why: Coach results re-render the whole shell (~110 ms each)
   - where: followups.d/
   - done when: a note exists for the backlog desk
   - evidence: this session's profile
   - verify: file exists

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
