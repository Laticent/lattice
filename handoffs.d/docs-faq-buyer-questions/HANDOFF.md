---
title: 📚 Docs · Compose-first site alignment
owner: John Luke Picard · session_01DPMMjG7B8Edk4yv7uXWbmU
branch: docs/faq-buyer-questions
pr: 4170
role: worker
desk: none
tags:
  - area:docs
  - area:website
line: docs-faq-buyer-questions
state: working
checkpoint: 25% (picard)
updated: 2026-12-14T02:12:18Z
budget: 9 agent runs (Opus)
goal: Expand /faq/ for buyers, security reviewers and evaluators, with every claim accurate to main
waits_on: "#4173 (the flake desk's fix for the export-media-addresses hang)"
unblocks: none
---

## Where it stands
#4170 is open at 58175ab. The FAQ is regrouped into Authoring and workflow, AI and reader views,
and Privacy, formats and licensing, with the new answers. The card grader's first round (MEDIUM)
asked for three privacy and license facts; all three are fixed in 58175ab (GitHub host for the
on-device model, the component search model download, the Marp bundle's license). A local
release build and the e2e smoke (199 passed) ran on 58175ab, and the screenshots were retaken.
CI on 58175ab is red only in `unit (node 22, shard 4/4)`: test/unit/cli/export-media-addresses.test.js
hung. That is the flake desk's known red; #4173 fixes it. Not retried (#33).

Same line of work, done: #4167 (site pages) merged at 9177765; #4171 (README, privacy, LICENSING)
is armed at 1da901c in the merge queue. Do not push to #4171.

## Open questions
None. The owner reviews the license wording on the card.

## Next steps, in order
1. **P1 · Merge main into #4170 once #4173 lands**
   - why: CI's unit shard 4 stays red until the hang fix is on main
   - where: docs/faq-buyer-questions; `git merge origin/main` (not rebase: #16 allows it here, since a specific commit from main is needed; name #4173 in the merge message)
   - done when: CI is green on the new head (add the `ci:run` label after the push)
   - evidence: the green `ci` beacon on the new head
   - verify: `gh api repos/laticent/lattice/commits/<sha>/check-runs`
2. **P2 · Regrade #4170 and post the card**
   - why: the merge ask needs a VERY HIGH card on the current head (#28)
   - where: the card grader for #4170 (round 2), then `npm run card`, then the PR comment
   - done when: the card is on the PR and `card ready #4170 <sha>` went to the command center
   - evidence: the card comment URL
   - verify: `npm run card -- --check <card.yml>` exits 0

## Gotchas met
- A push builds nothing without the `ci:run` label (#3656); the run consumes the label.
- `npm run card` caps the header at 38 columns and each field at 2 wrapped lines.
- The docs e2e reuses any server on port 4321: stop `astro dev` or `astro preview` first.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Push to #4171 while it is armed (a new head needs the owner's word again).
- Re-run the export-media-addresses test to get green (#33).
