---
title: "🏠 Home page #4224 · show the range, launch it as Feybon (Fable max)"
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
updated: 2026-12-28T09:18:04Z
budget: 2 agents (Opus), each resumed for later rounds
goal: "slice 1 of issue 4224: nothing false or broken on a first click"
waits_on: the owner's answer to the slice plan on issue 4224
unblocks: slices 2 to 5 of issue 4224
read_first: engineering/decisions/2026-12-21-homepage-unsell-audit.md
---

## Where it stands
PR #4681 is open as a draft. It removes the false "pixel-identical" claim from /features/, the
README, the command line's help and the code comments, fixes the footer's comparison link, and
redraws the home page's drift picture so every small slide shows whole. The checker reviewed
the code (no blocking defect, six small findings) and a fact-checker read the wording five
times; every finding is fixed on the branch. Every check the proof plan lists ran again on the
final build and passed; the numbers are in the PR body.

Not done yet: CI on the PR, the checker's grade, the pre-merge card.

## Open questions
### What should the site promise about rendering the same on every machine?
The comparison page and the principles page promise the same pixels on every machine, "this
year, next year". Neither holds. This PR leaves both sentences alone; a decision card on #4681
puts the wording to the owner, and `followups.d/4681-p1` keeps the item.

### Is the slice plan approved?
The plan is one comment on #4224 (five slices, one session, five PRs). Sent to the command
center as one question. No answer yet, so only slices 1 and 2 may be built.

## Next steps, in order
1. **P1 · Drive PR 4681 to a card**
   - why: a false claim and a broken picture are live
   - where: branch fix/home-nothing-false, PR 4681
   - done when: checker graded, CI green, card posted
   - evidence: the Tests table in the PR body
   - verify: npm run queue:precheck exits 0
2. **P2 · Slice 2: the design scene**
   - why: the page's one live proof the look can change
   - where: a new branch from main, docs/src/components/landing
   - done when: baked looks, labeled choices, no new script
   - evidence: before and after at 1440, 820 and 390
   - verify: the home specs and check:route-budget
3. **P3 · Slices 3 to 5, once approved**
   - why: they finish issue 4224
   - where: one branch and one PR each, from main
   - done when: the acceptance check on 4224 passes
   - evidence: in each slice's PR body
   - verify: the plan comment on issue 4224

## Gotchas met
- The site's web fonts are `font-display: optional`, so a title wraps on one line or two
  depending on the font and the browser. A drawing must hold either way; test both.
- A container query unit on the container itself reads an ancestor. Size the slide's own
  padding in percent and its children in `cqw`.
- An edit to `feybon.js`, even a comment, runs the whole engine tier in CI and the full unit
  suite in the commit hook (15 minutes), and adds engine rows to the proof plan. HARD RULE #18
  still wants a small stale sentence on the path fixed, so prove the built files are the same.
- `npm run build:check` fails when HANDOFF.md is older than the last work commit: checkpoint
  after each commit.
- `npm run look` and one-off Playwright scripts need the built site served by `astro preview`
  (`cd docs && npx astro preview`, stop it with `npx astro preview stop`).

## Unverified
- Safari on a real iPhone, iPad or Mac, and the iPhone Simulator. The WebKit runs are
  Playwright's WebKit build on Linux.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Touch Studio save or live-session code: 1.0.0 work has priority on shared resources.
- Build slices 3 to 5 before the owner approves the plan on #4224.
