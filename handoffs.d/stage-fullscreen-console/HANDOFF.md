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
line: stage-fullscreen-console
state: working
updated: 2026-12-18T05:03:38Z
budget: 1 agent runs (Opus)
goal: "#4016 green, conflict-free, with a 🚦 card on its current head"
waits_on: "#4232"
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

## Open questions
None.

## Next steps, in order
1. **P1 · Rerun the iOS Simulator Fill Stage suite on this head**
   - why: the fix's only reachable device surface; the card's ceiling (HARD RULE #23)
   - where: `gh workflow run platform-suites.yml --ref claude/stage-fullscreen-console -f suites=ios-safari-present-fill-stage`
   - done when: the suite is green on the pushed head
   - evidence: the run URL and its stage-end screenshot
   - verify: the log's `fill stage:` line has every step ok
2. **P2 · Merge main in again after #4232 merges**
   - why: #4232 touches run.mjs, probe.selftest.mjs, platform-suites.json and the requirements page
   - where: this branch; merge, never rebase (#31)
   - done when: no conflict with main, hooks green
   - evidence: the merge commit
   - verify: `npm run queue:precheck`
3. **P3 · Fresh 🚦 card on the new head, then the merge ask through the command center**
   - why: the posted card names an old head (#28)
   - where: `workflow/pre-merge-card.md` §Pre-merge card; `npm run card`
   - done when: a checker-graded card on the current head is on the PR
   - evidence: the PR comment
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
- The pre-commit `regex-census-recheck` fails with no output when `tools/recheck` is not installed:
  `npm ci --prefix tools/recheck --omit=optional --ignore-scripts`.
- The probe self-test needs the docs build served at :4321 (`npm run preview:e2e`).

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Read a question-card pick as a typed "take over": the relay gate refuses it.
