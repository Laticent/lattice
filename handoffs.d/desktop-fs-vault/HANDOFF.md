---
title: 🗄️ Storage D1
owner: James Tiberius Kirk · session_015KSkL5wcE1MkBpo92Uha87
branch: claude/desktop-fs-vault
pr: 4384
role: worker
desk: storage
tags: [storage, desktop]
line: desktop-fs-vault
state: review-ready
updated: 2026-12-19T13:55:00Z
budget: 1 checker run (Opus), resumed for each review and grade
goal: Vault slice 10a. In Lattice Studio Desktop the vault is the real ~/Documents/Lattice folder; edits flow both ways.
waits_on: the owner's merge question for #4384
unblocks: #4024 (the Studio Desktop release)
---

## Where it stands
PR #4384 is green on ecca9751, with a 🚦 card at VERY HIGH, graded by the checker on that head. It waits only on the
owner's merge question. Nothing is merged or armed. It touches Cargo files, so it never merges on its own.

- **Rust (`desktop/src-tauri/src/vault.rs`):** confinement, atomic writes, the stash, the OS trash, a per-folder index,
  the watcher. The `selftest` feature (`src/selftest.rs`) exists for CI only.
- **JS (`docs/src/lib/vault/desktop.ts`):** the core over a folder-aware memory index; reconcile; the 5-minute grace;
  iCloud placeholders; partial-folder holds; away decks restored under the same id. The Studio half is
  `studio-store.ts` `awayDeck`, `takeAwayDeck` and `purgeAwayDecks`.
- **CI:** the native macOS and Windows legs run the vault self-test in the built app (owner's raise, event 7417e98d).
- **Proof:** Xvfb runs of the real app (screenshots in the session); the self-test passed 9/9 on macOS and Windows.

## Open questions
None.

## Next steps, in order
1. **P1 · after "#4384 merged at <sha>"**
   - why: post-merge routine
   - where: main
   - done when: the merge commit is checked on main, then the 📋 standup and 🎯 brief are posted on the PR
   - evidence: the merge commit on main
   - verify: `git log origin/main --oneline -3`

## Gotchas met
- `test/unit/tools/proof-plan.test.js` read the working tree, so it failed any commit spanning desktop and docs. #4377
  fixed it on main.
- CI on a plain push is the `ci:run` gate (red with every job skipped). Add the `ci:run` label for each new head.
- The route-budget figure moves a few bytes as main moves. Read the per-PR allowance line in CI's docs-build log.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Push to #4384's head once it is approved or armed: the card carries its state.
