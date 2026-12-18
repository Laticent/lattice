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
updated: 2026-12-18T23:10:02Z
budget: 1 agent run (Opus)
goal: markdown-it 14.3.4 everywhere, its parse changes ported
waits_on: none
unblocks: Dependabot PR 4346
---

## Where it stands
cd8c10ee ports all four 14.3.4 changes; 1ddcff90 applies the checker's fixes (segmentsOf now linear, live-author-html.js html_re copy, small-budget splice fuzz, wording). npm test green; repeat-green 9 concurrent runs. Draft PR 4353. Left: bundle allowance, docs-build, card.

## Open questions
- Does the owner's "export changes STOP for my sign-off" apply? Exported bytes change only for edge inputs (U+00A0 in a tag, tables past 100k autocompleted cells, references past the budget); the corpus renders identically.

## Next steps, in order
1. **P1 · Declare the bundle growth**
   - why: docs-build fails on studio and playground eagerJsGz
   - where: docs/route-budget.d/4353-markdown-it-14-3-4.md
   - done when: CI docs-build is green
   - evidence: measure-route-base.sh numbers
   - verify: the CI check
2. **P2 · Card flow, then tell the deps desk**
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
