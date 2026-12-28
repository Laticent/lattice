---
title: 🏠 Home page
owner: John Luke Picard · session_01DPMMjJAT8EJ7ZxqWvW1RXA
branch: feat/home-design-scene
pr: 4733
role: worker
desk: none
tags:
  - line:home-page-4224
  - issue:4224
  - area:website
  - task:3/12
  - task-next:S2 last runs
line: home-page-4224
state: working
updated: 2026-12-28T21:37:57Z
budget: 3 agent runs (Opus) of about 10 for the whole line; continue the same two, never start new ones
goal: slice 2 of
waits_on: nothing for slice 2. A third PR for the plan's slices waits on the owner's answer to the plan on
unblocks: slices 3 to 5 of
shipped: "#4681 (edb515d24): slice 1, checked on feybon.com on 2026-12-28"
read_first: the body of PR 4733 (proof plan and results), engineering/decisions/2026-12-04-home-story-plan.md §16.4, engineering/workflow/pre-merge-card.md
---

## Where it stands
All code, tests and docs of slice 2 are committed and pushed; `main` merges in with no conflict. The PR is a draft and its body carries the 23-row proof plan with every result so far.
The build the results came from is this head's (`npm run build`, then `cd docs && npm run build`, about six minutes). Browser specs reuse a server on port 4321: `cd docs && npx astro preview --port 4321`, then `E2E_RECORD=off npx playwright test e2e/<spec> --reporter=list`.
Pictures are not in the branch. `artifacts/tools/shots/` takes them again, into a scratch folder; its scripts hold absolute scratch paths at the top, so set those first. `artifacts/tools/arms/` holds the failing arms (44 browser, 49 unit), `artifacts/measurements/` their results.

## Open questions
### Does the home page work pause until the usage reset (Sunday 2027-01-03 12:00 UTC)?
The command center relayed at 20:21 UTC on 2026-12-28 that the owner picked "Pause home page (Recommended)". After it, at about 21:20 UTC, the owner moved this session to Opus and typed "Continue" in it. The session went on, and told the command center so.
### Is the five-slice plan for #4224 approved?
Asked in the plan comment on #4224 (issue comment 8140595802). The command center relayed "let me look" on 2026-12-28 at 10:50 UTC. No approval yet, so no third PR of the plan opens.

## Next steps, in order
1. **P1 · Last runs on this head**
   - why: the icon commit came after the full runs
   - where: `docs/`, server on 4321
   - done when: `e2e/home-design-switch.spec.ts` passes in its eight projects (96 tests) and `npx vitest run` passes; both counts are in the PR body, rows 2 to 6 and 16
   - evidence: the two counts in the body's Tests table
   - verify: tier 0 gates, because no code changes
2. **P2 · Log the three finds as follow-ups**
   - why: the PR body and `docs/src/styles/masked-icons.test.ts` point at them
   - where: `followups.d/4733-p2-masked-glyphs-studio-and-engine.md`, `4733-p3-demos-close-up-when-their-script-fails.md`, `4733-p3-huddle-list-tabular-clips-last-row.md`; probes in `artifacts/tools/probes/`
   - done when: the three files are committed and `npm run build:check` passes
   - evidence: each file's own `evidence` line, measured, not remembered
   - verify: tier 0 gates, because it is notes only
3. **P3 · Code review by the same checker**
   - why: the plan promises one checker who reads the diff before the first grade
   - where: resume agent a43698b04f91b818d with SendMessage; send rows 14, 11 and 22 and the "slide on show first" half of rows 3 and 10, which it has not seen
   - done when: each finding is fixed or answered, and body row 18 says what it found
   - evidence: its report, summed up in row 18
   - verify: tier 1 checker, because the bake and shared stylesheets change
4. **P4 · Fact-check**
   - why: owner rule of 2026-12-21, every claim on the home page passes a fact-checker
   - where: resume agent a5a9dc1583c258d9e on the PR body, three changesets, both decision docs and the page's new words
   - done when: no claim is refuted; body row 19 says what it checked
   - evidence: its report, summed up in row 19
   - verify: tier 0 gates, because only words change
5. **P5 · The owner's look page**
   - why: a home-page change that adds something is the owner's pick (row 23)
   - where: `artifacts/tools/shots/all.sh` takes the pictures, `artifacts/tools/look/make-look.mjs <spec.json> <out-dir>` builds the page; publish it as a claude.ai page, then post the renders comment on PR 4733 with its link
   - done when: today's scene stands beside the new one at 1440, 820 and 390, light and dark, with the three layouts, the expanded view, forced colors, JavaScript off, the failure line, the 64 px of phone height, and the footer at 320 px
   - evidence: the page's link in the renders comment
   - verify: tier 0 gates, because it is pictures; look at each one
6. **P6 · CI green on the head**
   - why: rows 9, 12 and 20 are live claims
   - where: mark the PR ready, add the `ci:run` label
   - done when: every check passes and row 20 has the docs build time beside main's
   - evidence: the run's link
   - verify: tier 0 gates, because CI is the check
7. **P7 · The grade, the card and the ask**
   - why: it is how the owner merges
   - where: the same checker grades; `npm run handoff -- close`, commit, `npm run queue:precheck`, `npm run card`; owner's step for row 23, reply "ok 23" or "bad 23: what you saw"
   - done when: the card is on the PR, "card ready #4733 <sha>" is sent, and the plan comment on #4224 has the corrected phone-height line for slice 2 under it
   - evidence: the card's link
   - verify: tier 1 checker, because it sets the level
8. **P8 · Say "same input, same result" without the word pixels**
   - why: the owner asked for it on 2026-12-28 (relayed 10:55 UTC); feybon.com/comparison still promises "the same pixels"
   - where: followups.d/4681-p1-comparison-same-pixels-promise.md; `docs/src/pages/comparison.astro` lines 62 and 116, `docs/src/content/docs/principles.md` line 178
   - done when: two or three wordings for the three sentences, each confirmed by the fact-checker against `engineering/pipeline.md` §4a, are sent to the command center as one question
   - evidence: the question, with the fact-checker's verdicts
   - verify: tier 0 gates, because only words change

## Gotchas met
- With JavaScript off, Playwright's `page.addStyleTag` never returns; set styles with `page.evaluate`.
- The site header is sticky and covers the top of an element screenshot at 390 px and below; hide `.site-header` for the pictures and say so.
- A failing arm for an island that is in the page's HTML must change the HTML, not the island's script.
- Port 4321 may still hold a server for another build; compare the stylesheet's name in the page with `docs/dist/_astro/`.
- Comparing scenes with `main` in place shows false differences: every scene below the Thursday one sits a fraction of a pixel lower. Take that scene out of both pages first (`shots/others2.mjs`).

## Decisions
- Native radios, not the site's shared radio group: that one moved 195 to 785 bytes into every budgeted route's startup script.
- `bake.json` has a ceiling of 33,000 gzipped bytes. The number is mine, not the owner's; the card must say so.
- The icon fix covers the whole site, not only the home page's button, because it is one declaration on the shared icon class and the docs sidebar already had it (#4350).

## Unverified
- Safari on a real iPhone, iPad or Mac; the iPhone Simulator; a real Android device; a real screen reader; Windows high contrast.

## Caveats
- The page is 64 px taller on a 390 px touch phone, which misses #4224's "net 0 px on the phone". The owner decides at the look.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Open a third PR of the #4224 plan before the owner approves it.
- Merge, or arm auto-merge: the owner merges through the command center.
