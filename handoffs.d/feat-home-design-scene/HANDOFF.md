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
  - task-next:S2 look page, then CI
line: home-page-4224
state: working
checkpoint: 75% (picard)
updated: 2026-12-29T01:08:36Z
budget: 3 agent runs (Opus) of about 10 for the whole line; continue the same two, never start new ones
goal: "slice 2 of #4224: one slide in three layouts"
waits_on: nothing; slices 3 to 5 wait for the plan
unblocks: "slices 3 to 5 of #4224"
shipped: "#4681, slice 1 (edb515d24), checked live"
read_first: the body of PR 4733, then "How to do each step" below
---

## Where it stands
All code, tests and docs of slice 2 are committed and pushed; `main` merges in with no conflict. The code review found no blocker, and its ten findings are fixed. The fact-check refuted ten claims of 56; all ten are corrected. The PR body carries the 23-row proof plan with every result.
The build the results came from is this head's (`npm run build`, then `cd docs && npm run build`, about six minutes). Browser specs reuse a server on port 4321: `cd docs && npx astro preview --port 4321`, then `E2E_RECORD=off npx playwright test e2e/home-design-switch.spec.ts --reporter=list` (or another spec).
Pictures are not in the branch. `artifacts/tools/shots/` takes them again, into a scratch folder; its scripts hold absolute scratch paths at the top, so set those first. Scripts end in `.txt` because the lint-coverage gate counts every tracked `.mjs` and `.json`: copy them out and drop the ending to run them. `artifacts/tools/arms/` holds the failing arms (54 browser, 58 unit), `artifacts/measurements/` their results.

## Open questions
### Does the home page work pause until the usage reset (Sunday 2027-01-03 12:00 UTC)?
The command center relayed at 20:21 UTC on 2026-12-28 that the owner picked "Pause home page (Recommended)". After it, at about 21:20 UTC, the owner moved this session to Opus and typed "Continue" in it. The session went on, and told the command center so.
### Is the five-slice plan for #4224 approved?
Asked in the plan comment on #4224 (issue comment 8140595802). The command center relayed "let me look" on 2026-12-28 at 10:50 UTC. No approval yet, so no third PR of the plan opens.
### Which words replace "the same pixels" on two pages?
Asked on #4224 (issue comment 8166881854) and sent to the command center at 22:50 UTC on 2026-12-28. Two sets, every sentence checked; "name the noise" is recommended.

## Next steps, in order
1. **P1 · The owner's look page**
   - why: the owner picks home-page changes (row 23)
   - where: `artifacts/tools/shots` and `look`
   - done when: today and new stand side by side
   - evidence: its link in the renders comment
   - verify: tier 0 gates; look at every picture
2. **P2 · CI green on the head**
   - why: rows 9, 12 and 20 are live claims
   - where: mark #4733 ready, label `ci:run`
   - done when: every check passes
   - evidence: the run's link in row 20
   - verify: tier 0 gates, because CI is the check
3. **P3 · Fact-check of the changed claims**
   - why: owner rule of 2026-12-21 for the home page
   - where: resume agent a5a9dc1583c258d9e
   - done when: no claim is refuted
   - evidence: its report, summed up in row 19
   - verify: tier 0 gates, because only words change
4. **P4 · The grade, the card and the ask**
   - why: it is how the owner merges
   - where: `handoff -- close`, `queue:precheck`
   - done when: the card is on #4733
   - evidence: the card's link
   - verify: tier 1 checker a43698b04f91b818d grades
5. **P5 · The render promise, in its own small PR**
   - why: the owner asked on 2026-12-28, 10:55 UTC
   - where: `followups.d/4681-p1-comparison…`
   - done when: the picked words are on both pages
   - evidence: pictures at 1440, 820 and 390 px
   - verify: tier 0 gates, because only words change

## How to do each step
Read `engineering/decisions/2026-12-04-home-story-plan.md` §16.4 and `engineering/workflow/pre-merge-card.md` first.
- **P1.** `shots/all.sh` takes the pictures. `look/make-look.mjs` builds the page from `look/look-page.json.txt` and an output folder that holds the pictures. It shows today's scene beside the new one at 1440, 820 and 390, light and dark; then the three layouts, the expanded view, the states where the slide cannot show, the keyboard ring, high contrast, all 18 palettes, and the footer at 320 px. It says the page is 64 px taller on a phone. Publish it as a claude.ai page and post a comment on #4733 with its link.
- **P2.** Row 20 also needs the docs build time beside `main`'s.
- **P3.** Give the fact-checker the PR body, the changesets and §16.4, and name the claims that changed since its last read.
- **P4.** Commit after `handoff -- close`. The owner's step for row 23 is a reply: "ok 23" or "bad 23: what you saw". Send the command center `card ready` with the number and the head. Post the corrected phone-height line under the plan comment on #4224.
- **P5.** Three sentences: `docs/src/pages/comparison.astro` lines 62 and 116, `docs/src/content/docs/principles.md` line 178. Both sets of words are in the comment named above. Retire the follow-up in the same PR.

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
