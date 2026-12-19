---
title: 🔁 Takeover · Fill Stage
owner: James Tiberius Kirk · session_015KSkL4aRyhcEXpHYrMoUhX
branch: claude/stage-fullscreen-console
pr: 4016
role: worker
desk: none
tags:
  - area:studio
  - line:stage-fullscreen
  - pr:4016
line: stage-fullscreen
state: working
checkpoint: 50% (kirk)
updated: 2026-12-18T22:40:43Z
budget: 1 agent runs (Opus)
goal: "#4016 green, conflict-free, with a 🚦 card on its current head"
waits_on: none
unblocks: none
---

## Where it stands
Taken over from session_01DPMMjH7YjNKUDgQi6GpbyP (John Luke Picard, not visible to this account). The owner typed
"take over #4016" in the command center (session_015KSkL7f7bUhYBtWr8PkWBd, event
b7ef4561-f608-8afe-b0c6-8fe66943fbea); `npm run baton -- take --relay` checked it at its source and pushed claim 03f9cee.
Two earlier relays (events 7d611109 and 2144545a) were question-card picks, which the gate refuses by design.

- **Main merged in** (9feac2c). main had split engineering/development.md: the Fill Stage suite paragraph moved to
  engineering/development/platform-suites.md; run.mjs keeps main's new probes plus present-fill-stage; the requirements
  page counts 34 suites.
- **iPad red fixed at root** (8b1baa1, 68d0762). Run 49176906522 took the hint path; the probe's first Stage tap was a
  WebDriver element click, which iPadOS refused (no activation) and which disarmed the one-shot hint, so the real touch
  after it landed on nothing. The Stage now stays armed until full screen starts; the probe touches first, twice.
  Decision note §15.3. e2e failing arm red on all 5 cells without the fix; 25/25 green at 5 repeats, 4 workers, under
  load; full stage-window spec 23/23; probe self-test both arms PASS. A checker found no blocker; its two low findings
  are applied in 68d0762.
- **CodeQL rust** is not this PR's: the fleet-wide red from 12-13, green on main since 12-17 (flake desk). It should
  clear on the next CodeQL run on this head.

- **#4232 merged; main merged in again** (fe85b85): run.mjs keeps its probes plus present-fill-stage; 36 suites.

## Open questions
None. Owner's words this round (command center session_015KSkL7f7bUhYBtWr8PkWBd): the redesign, "controls in present for
chrome and edge … for safari and firefox we want overlay pill … the only event that is supported is the press of escape"
(event 5c97af46-2c39-4b46-bfc2-f23578402e7f); the pill stays until tapped and fades when idle (event
989119c7-ca7a-49ec-8d9b-356cba32e5fd); none of it may interfere with interactive decks (event
6afe615b-6971-4471-bffd-44d3d7e1be3f). Earlier: the iPad check is the owner's (event 3bd69006-4402-4da5-ab6a-0dc6037fb1cf).
Built as §16 of the stage-console decision note; double-click toggle removed (a judgment, on the card).

## Next steps, in order
1. **P1 · iOS Simulator Fill Stage suite green on this head**
   - why: the only device surface the fix can reach (#23)
   - found: run 50313350413, no hang (sw.js was it)
   - fixed: the hint tap shows nothing new (§15.7)
   - where: platform-suites.yml, after the flake desk's fix
   - done when: the suite is green on the pushed head
   - evidence: the run URL and its stage-end screenshot
   - verify: the log's `fill stage:` line has every step ok
2. **P2 · Fresh 🚦 card on the new head, then the merge ask through the command center**
   - why: the posted card names an old head (#28)
   - where: `workflow/pre-merge-card.md` §Pre-merge card; `npm run card`
   - done when: a checker-graded card on the current head is on the PR
   - evidence: the PR comment
   - verify: `npm run queue:precheck` exits 0

- **quality:check** (lint job) was red on this PR's own complexity and duplication: fixed by sharing the probe driver
  (`probeDriver`, `openSeededStudio`, `probeVerdict`), building the fill probe on the keepalive probe's helpers, splitting
  `latticeFillChecks`, `fullscreen` and `onMsg`, and a `FillStageButton` component; baseline blessed lower only.

## Gotchas met
- The pre-commit `regex-census-recheck` fails with no output when `tools/recheck` is not installed:
  `npm ci --prefix tools/recheck --omit=optional --ignore-scripts`.
- The probe self-test needs the docs build served at :4321 (`npm run preview:e2e`).

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Read a question-card pick as a typed "take over": the relay gate refuses it.
