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
updated: 2026-12-18T22:40:40Z
budget: 1 agent run (Opus)
goal: move markdown-it to 14.3.4 everywhere and port its four parse changes so Dependabot
waits_on: none
unblocks: Dependabot
---

## Where it stands
Committed cd8c10ee: all four 14.3.4 changes ported (block.ts table budget + tag whitespace, inline.ts reference budget + tag whitespace, deck.ts splice fallback, model-tokens.mjs env parity), locks deduped to 14.3.4, pin test extended. npm test green, vitest 96/96. Draft PR #4353. Checker a5eb4301756a062f2 found no correctness defect (fuzzes 0 mismatches, 713-deck render hash identical 14.3.3 vs 14.3.4) and listed fixes, being applied.

## Open questions
- Does the owner's "export changes STOP for my sign-off" apply? Exported bytes change only for edge inputs (U+00A0 in a tag, tables past 100k autocompleted cells, references past the budget); the corpus renders identically.

## Next steps, in order
1. **P1 · Apply the checker's findings**
   - why: segmentsOf is quadratic in slides x table entries; live-author-html.js still uses \s; README/changeset wording
   - where: docs/src/lib/segno-languages/deck.ts, lib/core/live-author-html.js, README, changeset, inline.ts ReferenceBudget doc
   - done when: cursor in segmentsOf, ws fix + test, small-budget splice fuzz committed
   - evidence: npm run bench before/after; failing arms
   - verify: node --test test/unit/core/deck-model.test.js test/unit/core/live-author-html.test.js
2. **P1 · Bundle allowance**
   - why: docs-build fails on studio/playground eagerJsGz growth
   - where: docs/route-budget.d/4353-markdown-it-14-3-4.md
   - done when: CI docs-build green
   - evidence: measure-route-base.sh numbers
   - verify: CI check
3. **P2 · Card flow, then tell the deps desk (session_015KSkL47VF3VUBRSeaaFEaF) #4346 needs a fresh head**

## Gotchas met
- npm 10.9.9 rewrites unrelated libc fields in package-lock.json: edit the root lock surgically.
- A failing deepEqual on 300k-entry views OOMs: compare serialized text.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Push to Dependabot's branch for #4346.
