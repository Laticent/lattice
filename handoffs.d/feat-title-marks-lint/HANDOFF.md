---
title: "✨ Lint: warn on bold or strikethrough in a title"
owner: John Luke Picard · session_01DPMMjJY2egqdQXnnVXzpiQ
branch: feat/title-marks-lint
pr: 4419
role: worker
desk: none
tags:
  - line:styled-titles
  - pr:4419
line: styled-titles
state: working
updated: 2026-12-21T02:10:52Z
budget: 3 agent runs (Opus)
goal: warn on bold or strike in a title
waits_on: none
unblocks: none
---

## Where it stands
PR #4419 is ready and labeled `ci:run`. `title-marks` (lib/authoring/slide-titles.js) reads `bold`/`strike` from the
title kernel's scan (lib/core/title-runs.mjs `titleForms`); the bold fix is refused on a line with `[`, `<` or `://`.
The owner's lint-size raise (#4418, +640 B for this PR) is on main and merged in at f08df54. CI was green on f08df54.
The checker's first grade was MEDIUM (an open code fence silenced `title-missing`); raise round 1 (acf1331) fixes it,
with failing-arm tests. CI on acf1331 is running.

## Open questions
None.

## Next steps, in order
1. **P1 · Re-grade and post the card**
   - why: a merge ask needs the card
   - where: PR #4419
   - done when: card posted on the PR
   - evidence: CI green, checker grade
   - verify: `npm run card` exits 0

## Gotchas met
- A draft PR skips CI, and each run spends `ci:run`: re-add the label after every push (engineering/gotchas/ci.md).
- Editing the PR body after a push starts an unsignalled run whose `ci` gate fails; the labeled run is the one that counts.
- The commit hook runs the affected tests: about 11 minutes a commit.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Open a separate lint-ceiling raise PR: the owner chose #4418 to carry it (event 0283a368).
