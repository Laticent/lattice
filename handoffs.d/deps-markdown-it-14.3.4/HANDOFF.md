---
title: markdown-it 14.3.4 port
owner: James Tiberius Kirk · session_015KSkL5xK95yxfTgpxb2N1w
branch: deps/markdown-it-14.3.4
pr: 4353
role: worker
desk: none
tags: []
line: markdown-it-14-3-4
state: working
checkpoint: 50% (kirk)
updated: 2026-12-18T22:42:06Z
budget: 1 agent run (Opus)
goal: markdown-it 14.3.4 everywhere, its four parse changes ported, so Dependabot PR 4346 can go green
waits_on: none
unblocks: Dependabot PR 4346
---

## Where it stands
Committed cd8c10ee: all four 14.3.4 changes ported (block.ts table budget + tag whitespace, inline.ts reference budget + tag whitespace, deck.ts splice fallback, model-tokens.mjs env parity), locks deduped to 14.3.4, pin test extended. npm test green, vitest 96/96. Draft PR #4353. Checker a5eb4301756a062f2 found no correctness defect (fuzzes 0 mismatches, 713-deck render hash identical 14.3.3 vs 14.3.4) and listed fixes, being applied.

## Open questions
- Does the owner's "export changes STOP for my sign-off" apply? Exported bytes change only for edge inputs (U+00A0 in a tag, tables past 100k autocompleted cells, references past the budget); the corpus renders identically.

## Next steps, in order
1. **P1 · Apply the checker's findings**
   - why: segmentsOf is quadratic; live-author-html.js still uses \s
   - where: segno-languages deck.ts, lib/core/live-author-html.js
   - done when: cursor in segmentsOf; ws fix with a test
   - evidence: npm run bench before and after; failing arms
   - verify: node --test test/unit/core/deck-model.test.js
2. **P1 · Declare the bundle growth**
   - why: docs-build fails on studio and playground eagerJsGz
   - where: docs/route-budget.d/4353-markdown-it-14-3-4.md
   - done when: CI docs-build is green
   - evidence: measure-route-base.sh numbers
   - verify: the CI check
3. **P2 · Card flow, then tell the deps desk**
   - why: PR 4346 needs a fresh head after merge
   - where: PR 4353
   - done when: card posted, desk told
   - evidence: the card comment
   - verify: npm run card exits 0

## Gotchas met
- npm 10.9.9 rewrites unrelated libc fields in package-lock.json: edit the root lock surgically.
- A failing deepEqual on 300k-entry views OOMs: compare serialized text.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Push to Dependabot's branch for #4346.
