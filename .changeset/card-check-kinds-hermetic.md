---
---

`npm run card -- --check` now reads the kinds of work from the branch's commits alone, so it gives the same answer whatever is staged or untracked.

- A pre-commit hook runs the card's tests on a dirty tree; a staged change spanning several kinds (a merge from
  main always does) made the proof-plan CLI test fail on the tree, not the code (HARD RULE #32).
- A full `npm run card` still adds uncommitted work, so a posted card covers the whole branch.
