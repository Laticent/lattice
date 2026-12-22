---
title: "🧪 Flake fix: 12-22 nightly, deck chip pages (#4456) + toast-clearance"
owner: unsigned (LATTICE_ACTOR not set) · session_01DPMMjEvjYWdC9gMTZgyu4R
branch: feat/studio-stored-page-count
pr: 4482
role: worker
desk: none
tags:
  - flaky-test
  - origin:desk-flaky
line: page-count
state: working
updated: 2026-12-22T22:16:41Z
budget: about 16 agent runs (Opus)
goal: Exact page counts in the switcher, no hedge
waits_on: none
unblocks: the image-list PR (7bc08fae)
---

## Where it stands
P1 to P4 are built on this branch: built-in decks ship the PDF render's count (builtin-pages.json,
tools/build-builtin-pages.mjs), the preview's split renders correct a deck's count (`deckPages`, `slideRendered`), a PDF
export stores its total (`deckRendered`), and the chip, switcher, status strip and Version history read "N pages". The
checker's two code-review rounds are fixed (one P3 logged in followups.d) and it grades HIGH, the studio ui ceiling. The
lint job's quality check is fixed: the shell's page counting moved into page-runs `useDeckPages`, studio-store dropped
one import (hub limit 20), and the tool lost its import clone. Studio eager JS is past the ceiling (CI measured +534 B
at 5ccf070, about 300 B past it); it waits on #4403's +2 KB, and the command center knows. Left: CI on the new head,
re-measure and re-declare the bytes, close the handoff, post the card.

## Open questions
None. The owner picked the plan below (bad7dac7).

## Next steps, in order
1. **P1 · Built-in decks ship exact counts**
   - why: exact from the first open (bad7dac7)
   - where: the docs build; the built-in decks
   - done when: built-ins read an exact count
   - evidence: build-time render = the PDF render
   - verify: count equals the exported PDF's pages
2. **P1 · Measured slides correct user decks**
   - why: no extra render, ever (bad7dac7)
   - where: single-slide-render.ts, studio-store
   - done when: a split slide updates the count
   - evidence: per-slide pages under slide fnv
   - verify: unit test plus a browser probe
3. **P1 · Export writes the full total**
   - why: the export renders the whole deck
   - where: share-export.ts
   - done when: an export stores its page total
   - evidence: a PDF export probe
   - verify: stored count equals the PDF pages
4. **P1 · One unit, no hedge, in every label**
   - why: "or more" reads incompetent (a4895bb3)
   - where: page-runs.tsx, studio-store, status bar
   - done when: menu, chip, status bar read N pages
   - evidence: npm run look at 1440, 820, 390
   - verify: decks.spec and chip specs updated
5. **P2 · Bytes, changeset, card**
   - why: Studio sits 25 B under its ceiling
   - where: route-budget.d; #4403 holds +2 KB
   - done when: declared; card with claim 17
   - evidence: measure-route-base on a main merge
   - verify: if #4403 hasn't landed, tell the CC

## Owner answers
- b26e3f48: store each deck's page count on save or leave; older decks counted once and written back.
- 91885979 ("47A"): an fnv fingerprint stored with the count, exact on every path.
- a4895bb3: "N pages or more makes us seem incompetent. we already know the page count of the initial decks and we
  need to capture their page count. Subsequent decks that are created are updated. We need to be able to tell
  exactly how many pages with minimal effort."
- 4e2de1bd: "we are eventually consistent but that doesn't mean we don't know what we know at t0, t1, tn, etc"
- bad7dac7: "Build it (Recommended)" for Next steps 1 to 4 (command center session_01DPMMjHboqSrg81guj7AHeg).
- 7bc08fae: the image-list PR comes after this one: image references only, no other fields.

## Decisions
- The save counts from `hub.outline()` only when `.source === src`; that gave back 83 B against a ref fed every render.
- The read path (`deckMetaFor`) trusts the length check; every writer rewrites the entry with the fingerprint.
- Lente's count is structural; only slides the measured split cuts again differ (overflow, a chart insight's page).
  The preview measures one slide at a time (single-slide-render.ts ~2626, reports via `hub.pages`, hub.ts:627);
  share-export.ts ~439 renders the whole deck.

## Unverified
- Claim 17: the switcher on a real iPhone, the owner's step (studio ui stops at HIGH without it).

## Caveats
- Studio eager JS has 25 B of room. The new work needs #4403's +2 KB (ejected, being fixed): tell the command
  center, never raise a ceiling yourself.
- The posted card (comment 7963064141) is marked stale; post a new one on the new head.

## Gotchas met
- A push runs no CI here: add the `ci:run` label for each head; drafts skip CI.
- A push to an armed PR drops its arm: check `auto_merge` and tell the command center first.
- `page.clock.install()` keeps pace with the wall clock; use `pauseFrames` and `stepFramesUntil` (frame-clock.ts).
- Two docs builds at once break `measure-route-base.sh`; run one at a time.
- A merge clean on GitHub's terms can still be red together (decks.spec :65 with #4476): test the merge locally.
- Card fields wrap at 2 lines; a studio ui card tops out at HIGH (pre-merge-card.md §Verification profiles).

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge anything: the owner merges through the command center.
