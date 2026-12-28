---
title: 🏠 Home page
owner: John Luke Picard · session_01DPMMjJAT8EJ7ZxqWvW1RXA
branch: fix/home-nothing-false
pr: 4681
role: worker
desk: none
tags:
  - area:website
  - issue:4224
  - line:home-page-4224
  - origin:command-center
line: home-page-4224
state: working
updated: 2026-12-28T07:34:53Z
budget: 2 agent runs (Opus)
goal: Slice 1 of
waits_on: the owner's answer to the slice plan on
unblocks: slices 2 to 5 of
read_first: engineering/decisions/2026-12-21-homepage-unsell-audit.md
---

## Where it stands
PR #4681 is open as a draft with four commits: the false "pixel-identical" claim removed from
/features/ and the README, the footer's comparison link fixed, the home page's drift picture
redrawn so every small slide shows whole, and three follow-up notes. Every check the proof plan
lists ran locally on the built site and passed; the numbers are in the PR body.

Not done yet: CI on the PR, the checker's code review and grade, the pre-merge card.

## Open questions
### What should the site promise about rendering the same on every machine?
The comparison page and the principles page promise the same pixels on every machine, "this
year, next year". Neither holds. This PR leaves both sentences alone; a decision card on #4681
puts the wording to the owner, and `followups.d/4681-p1` keeps the item.

### Is the slice plan approved?
The plan is one comment on #4224 (five slices, one session, five PRs). Sent to the command
center as one question. No answer yet, so only slices 1 and 2 may be built.

## Next steps, in order
1. **P1 · Drive #4681 to a card**
   - why: the false claim and the broken picture are live on the site today
   - where: branch `fix/home-nothing-false`, PR #4681
   - done when: CI is green, checker `a81f5e6395e3267c2` has reviewed the diff and graded, the
     🚦 card is on the PR and the command center has `card ready #4681 <sha>`
   - evidence: the PR body's Tests table; logs and screenshots are named there
   - verify: `npm run queue:precheck` exits 0; `npm run card -- --check`
2. **P2 · Slice 2: the "Change the design. Keep the idea." scene**
   - why: it is the home page's one live proof that the look changes and the words do not
   - where: a new branch from `main`; `docs/src/components/landing/`, `docs/scripts/bake-home-slides.mjs`
   - done when: the scene shows engine-baked looks behind labeled choices, adds no startup
     script and no page height, and a test holds that the words never change
   - evidence: screenshots at 1440, 820 and 390, light and dark, beside today's page
   - verify: the home page's specs, `check:route-budget`, the story plan's limits
3. **P3 · Slices 3 to 5, after the owner approves the plan**
   - why: the close, the three honest lines and the #3771 defects finish #4224
   - where: one branch and one PR each, from `main`
   - done when: #4224's acceptance check passes and #3771 and #3783 carry closing tables
   - evidence: per slice, in its PR body
   - verify: per slice

## Gotchas met
- The site's web fonts are `font-display: optional`, so a title wraps on one line or two
  depending on the font and the browser. A drawing must hold either way; test both.
- A container query unit on the container itself reads an ancestor. Size the slide's own
  padding in percent and its children in `cqw`.
- A comment-only edit to `feybon.js` still runs the whole engine tier in CI and in the merge
  queue, and adds an owner sign-off row to the plan. Keep it out of a website PR.
- `npm run look` and one-off Playwright scripts need the built site served by `astro preview`
  (`cd docs && npx astro preview`, stop it with `npx astro preview stop`).

## Unverified
- Safari on a real iPhone, iPad or Mac, and the iPhone Simulator. The WebKit runs are
  Playwright's WebKit build on Linux.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Touch Studio save or live-session code: 1.0.0 work has priority on shared resources.
- Build slices 3 to 5 before the owner approves the plan on #4224.
