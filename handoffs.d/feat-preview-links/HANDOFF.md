---
title: 🏁 Bakeoff · tappable links in the Studio preview
owner: John Luke Picard · session_01DPMMjGEQhk1CHesU3QQ3wE
branch: feat/preview-links
pr: 4533
role: worker
desk: none
tags:
  - line:preview-links
line: feat-preview-links
state: working
updated: 2026-12-25T02:40:04Z
budget: 1 checker (Opus), resumed for code reviews and the plan
goal: Tappable links in the Studio preview and Present
waits_on: none
unblocks: none
---

## Where it stands
- Rebuilt on main after #4352 merged (461dc41): 2 work commits (e9b349c core rule + frame guard; 206aff3 Studio,
  Present, Playground wiring, docs). The old branch is local-only at backup/preview-links-v1.
- Hold, its click swallow and the page selection guard are #4352's link-hold-host.js; this line dropped its own.
- Evidence so far: unit (link-open 16/16, link-press 10/10, Studio+Present+live 479/479); e2e preview-links +
  link-safety 49/49 across all projects, --repeat-each=3 --workers=6 147/147; failing arms shown.
- Checker review of 23b6e4e: no must-fix. Its should-fixes are done in 009cd23 (bubble: focus on Open, Escape,
  "Link: <address>" name, any other key hides; frame bubble hides on key/pagehide; page labels a frame link;
  one predicate tapShowsAddress held to the frame by a 32-case table). Nit 5 (Present's next-slide tile shows
  a bubble, since it is a preview frame) goes to the owner on the card.
- First real CI (23b6e4e): lint (quality ratchet) and docs-build (playground route budget) red; fixed in 3204c51
  (hoverAt split, e2e helpers shared, playground: +1400 declared). Ratchet clean locally; e2e 49/49 again.
- Feybon rename (#4223): #4533 merges after it; then merge main in and apply the desk's script. New
  identifiers are brand-free (__linkHandingOff, __linkHandOffGuard, __linkHandOffTimer, data-link-open).
- CI on b8f79da all green. Checker card grade: HIGH (ceiling: device iPhone/iPad, owner for Windows). Its three
  in-session raises landed in 0966ec1 (Present #1 tap, sideways-phone controls stay away on a link tap, middle drag
  on a link zooms; Shift/Alt in the Studio). Failing arms shown (slide map off, tap claim off).
- Load A/B (7 specs, desktop, 4 busy cores, --repeat-each=3 --workers=6): base 461dc41 11 failed, branch 13; same
  tests, same 60 s fake-clock timeouts. Pre-existing: goes to the flake desk as a 🧱 line.
- Render chain alone: integration and venue OK; local regress timed out with cross-machine drift; the runner
  golden diff is the proof.
- One load-only StudioShell vitest flake seen once (posture dial tests, under a concurrent tsc); not reproduced
  alone or on main; to report as a 🧱 line if it recurs.

## Open questions
None.

## Next steps, in order
1. **P1 · CI green on #4533**
   - why: the merge gate
   - where: PR #4533 checks
   - done when: every required check is green
   - evidence: the checks page
   - verify: `gh api repos/laticent/lattice/commits/<head>/check-runs`
2. **P1 · `npm run look` at 1440/820/390, the code checker's review, the card**
   - why: pre-merge-card.md §Pre-merge card
   - where: PR #4533
   - done when: the 🚦 card is on #4533 with the owner's device steps
   - evidence: card + artifacts
   - verify: `npm run queue:precheck`, then `npm run card`

## Gotchas met
- `docs/src/lib` may not import `docs/src/playground` (structure gate).
- A stale node_modules after main moved breaks markdown-it pins: `npm install` first.
- Playwright WebKit's touchscreen tap reaches into a pointer-events-none frame; a real iPhone does not.

## Do not
- Push to a branch another session holds (HARD RULE #31).
