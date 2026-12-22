---
title: "🧪 Flake fix: 12-22 nightly, deck chip pages (#4456) + toast-clearance"
owner: John Luke Picard · session_01DPMMjDxWuuUYgXFfCEJYub
branch: feat/studio-stored-page-count
pr: 4482
role: worker
desk: none
tags:
  - flaky-test
  - origin:desk-flaky
  - claim:test:toast-clearance:233
line: feat-studio-stored-page-count
state: working
checkpoint: 75% (picard)
updated: 2026-12-22T16:16:01Z
budget: about 11 agent runs (Opus)
goal: Every deck in the switcher reads "N pages or more" from a stored page count (owner, event b26e3f48)
waits_on: the checker's second-round grade of 269ea04; CI on 269ea04
unblocks: the image-list PR (owner, event 7bc08fae)
claims:
  - test:toast-clearance#233
---

## Where it stands
This session works for the 🧪 flake desk (session_01DPMMjFe7C6zbE4qbR8qAgG) on the 12-22 Studio nightly reds, plus
two owner picks the command center relayed.

- #4474 (toast-clearance :141 on gecko) merged at ccbef93.
- #4476 (decks :65, read-article-charts :62, present-chunk-hr :67): VERY HIGH card on 5d52227, `card ready` sent.
  Its arm at 2f618a7 dropped when 5d52227 (the quality-gate fix) was pushed; it needs a fresh owner word.
- #4478 (toast-clearance :233 and :266; new lifetime test in notices-render): ready for review, CI green on
  44f1a7b, checker grading. Its nightly reds are only :142, which #4474 fixed on main.
- #4482 (this branch, stored page counts): the second commit fixes the first review's MEDIUM findings
  (vault hydrate dropped counts, stand-in text counted, no save-path test). Checker re-grading 269ea04.
  Studio eager JS +214 B, declared in docs/route-budget.d/studio-stored-page-count.md.

## Open questions
None.

## Next steps, in order
1. **P1 · Card #4478**
   - why: it holds a nightly red on main (:233, :266)
   - where: PR #4478, branch fix/e2e-toast-share-pinned
   - done when: the 🚦 card is on the PR and the command center has `card ready #4478 <sha> <level>`
   - evidence: the checker's grade of 44f1a7b; CI green on 44f1a7b
   - verify: `gh api repos/Laticent/lattice/pulls/4478` head matches the card's sha
2. **P1 · Card #4482**
   - why: the owner's "Build it" (event b26e3f48)
   - where: this branch; close this folder first (`npm run handoff -- close`), so the card is on the final head
   - done when: the checker grades the final head and the card is posted
   - evidence: rows 1 to 15 of the PR body's proof plan
   - verify: `npm run queue:precheck` exits 0
3. **P2 · Rebase #4482 when #4476 merges**
   - why: both change docs/e2e/decks.spec.ts; `:65`'s saved row then reads "N pages or more"
   - where: docs/e2e/decks.spec.ts
   - done when: decks.spec passes on desktop against a local build:e2e
   - evidence: the e2e run
   - verify: `npm run queue:precheck` reports a conflict first (#16)
4. **P2 · Image list PR**
   - why: the owner's "Add image list too" (event 7bc08fae); the flake desk confirmed no fresh word is needed
   - where: a new branch from main after #4482; studio-store list entry, Library.tsx `readOtherSources`
   - done when: the Library's "used in N decks" reads stored image references, not every deck's text
   - evidence: unit tests, a browser probe, the eager-JS delta declared
   - verify: no fields beyond the image list (command center's note)

## Gotchas met
- A push to an armed PR drops its arm: tell the command center before pushing to one.
- A push runs no CI here: add the `ci:run` label, and mark a draft ready, or every job is skipped.
- `page.clock.install()` alone keeps pace with the wall clock: an expect's retries wait a timer out. Pause it.
- Two docs builds at once made `measure-route-base.sh` stop silently; run it alone.
- The decks in a default e2e storage state stay in localStorage; vault mode needs `lattice-deck-storage: vault`
  and a persistent profile.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge anything: the owner merges through the command center.
