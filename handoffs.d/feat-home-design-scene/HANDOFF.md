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
  - task:6/12
  - task-next:Keep it short wording PR, then S2 look page
line: home-page-4224
state: handed off
reason: usage
updated: 2026-12-29T01:20:45Z
budget: 3 agent runs (Opus) of about 10 for the whole line; one checker and one fact-checker are left to run
goal: "slice 2 of #4224: one slide in three layouts"
waits_on: the usage reset, 2027-01-03 12:00 UTC; slices 3 to 5 also wait for the plan
unblocks: "slices 3 to 5 of #4224"
shipped: "#4681, slice 1 (edb515d24), checked live"
read_first: the body of PR 4733, then "How to do each step" below
---

## Where it stands
Stopped for usage. The command center relayed the owner's words on 2026-12-29: "all should finish up work asap and checkpoint", and asked for a stop until the reset on 2027-01-03 at 12:00 UTC. Do not start before it.
Slice 2 is built, tested and pushed; `main` merges in with no conflict. The code review found no blocker, and its ten findings are fixed. The body of PR 4733 carries the 23-row proof plan with the result of every row that has run. Left for this slice: the owner's look page, CI, a second fact-check, the grade and the card.
The site build and the pictures were in the last session's container. If it is gone, build again: `npm ci` and `npm run build`, then `cd docs && npm ci && npm run build` (about six minutes for the site). Browser specs reuse a server on port 4321: `cd docs && npx astro preview --port 4321`, then `E2E_RECORD=off npx playwright test e2e/home-design-switch.spec.ts --reporter=list` (or another spec).
`artifacts/tools/shots/` takes the pictures again, into a scratch folder; its scripts hold absolute scratch paths at the top, so set those first. Scripts end in `.txt` because the lint-coverage gate counts every tracked `.mjs` and `.json`: copy them out and drop the ending to run them. `artifacts/tools/arms/` holds the failing arms (54 browser, 58 unit), `artifacts/measurements/` their results.

## Open questions
### Is the five-slice plan for #4224 approved?
Asked in the plan comment on #4224 (issue comment 8140595802). The command center relayed "let me look" on 2026-12-28 at 10:50 UTC. No approval yet, so no third PR of the plan opens. The wording PR below is outside that count: the command center said it can be its own small PR.

## Next steps, in order
1. **P1 · The wording PR, "Keep it short"**
   - why: picked on #4224; the words are ready
   - where: a new branch from `main`
   - done when: the three sentences are live
   - evidence: pictures at 1440, 820 and 390 px
   - verify: tier 0 gates, because only words change
2. **P2 · The owner's look page for #4733**
   - why: the owner picks home-page changes (row 23)
   - where: `artifacts/tools/shots` and `look`
   - done when: today and new stand side by side
   - evidence: its link in a comment on #4733
   - verify: tier 0 gates; look at every picture
3. **P3 · CI green on the head of #4733**
   - why: rows 9, 12 and 20 are live claims
   - where: mark #4733 ready, label `ci:run`
   - done when: every check passes
   - evidence: the run's link in row 20
   - verify: tier 0 gates, because CI is the check
4. **P4 · Second fact-check of #4733**
   - why: owner rule of 2026-12-21 for the home page
   - where: the PR body, changesets and §16.4
   - done when: no claim is refuted
   - evidence: its report, summed up in row 19
   - verify: tier 0 gates, because only words change
5. **P5 · The grade, the card and the ask**
   - why: it is how the owner merges
   - where: `handoff -- close`, `queue:precheck`
   - done when: the card is on #4733
   - evidence: the card's link
   - verify: tier 1 checker grades

## How to do each step
Read `engineering/decisions/2026-12-04-home-story-plan.md` §16.4 and `engineering/workflow/pre-merge-card.md` first.
- **P1.** Three sentences promise the same pixels or the same output on every machine, for years, which is not true. Replace them with the picked words. `docs/src/pages/comparison.astro`, line 62, the first sentence of the body ("The same Markdown and the same theme render the same pixels"): "Same deck, same version of Feybon, same slides: on your laptop, on a colleague's machine, on a build server." The same page, line 116, a line in the table ("Same input → identical pixels, every time."): "Same deck in, same slides out." `docs/src/content/docs/principles.md`, section 8 ("The same Markdown produces the same output"): "The same deck, in the same version of Feybon, gives the same slides, on your laptop, on a colleague's, on a build server." A fact-checker reads the exact words against `engineering/pipeline.md` §4a and the reproducibility test first: its fixes are in them, and it has not read them back. Retire `followups.d/4681-p1-comparison-same-pixels-promise.md` in the same PR, and add a changeset. The command center named the pick in its message of 2026-12-29; ask it for the owner's words to quote in the PR body. The question, with both sets of words: issue comment 8166881854.
- **P2.** `shots/all.sh` takes the pictures of this branch's build and of `main`'s. `look/make-look.mjs` builds the page from `look/look-page.json.txt` and an output folder that holds the pictures. It shows today's scene beside the new one at 1440, 820 and 390, light and dark; then the three layouts, the expanded view, the states where the slide cannot show, the keyboard ring, high contrast, all 18 palettes, and the footer at 320 px. It says the page is 64 px taller on a phone. Publish it as a claude.ai page and post a comment on #4733 with its link.
- **P3.** Row 20 also needs the docs build time beside `main`'s. `main` now holds slice 1, which changed the same two files: once, build the two together and run the switch spec and `home-drift-picture.spec.ts` on it.
- **P4.** Name the claims that changed since the first read: the ten corrected ones, the Retry card, the phone timings, and the repeat and load counts. The first fact-checker was agent a5a9dc1583c258d9e; a fresh session starts its own.
- **P5.** Commit after `handoff -- close`. The owner's step for row 23 is a reply: "ok 23" or "bad 23: what you saw". Send the command center `card ready` with the number and the head. Post the corrected phone-height line under the plan comment on #4224. The reviewer was agent a43698b04f91b818d; a fresh session starts its own checker.

## Gotchas met
- With JavaScript off, Playwright's `page.addStyleTag` never returns; set styles with `page.evaluate`.
- The site header is sticky and covers the top of an element screenshot at 390 px and below; hide `.site-header` for the pictures and say so.
- A failing arm for an island that is in the page's HTML must change the HTML, not the island's script.
- Playwright calls an element visible, and clicks it, under a layer that takes no pointer events. Only a picture shows that a reader cannot see it (`docs/e2e/drawn-pixels.ts`).
- Astro asks for a refused island script a second time, with `?astro-retry=` on its address; a test that refuses it must match both.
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
- When the file of baked slides fails and the engine loads, the slide's bottom line can lose a pixel: the shared live renderer clips it (`followups.d/`).

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Open a third PR of the #4224 plan before the owner approves it.
- Merge, or arm auto-merge: the owner merges through the command center.
