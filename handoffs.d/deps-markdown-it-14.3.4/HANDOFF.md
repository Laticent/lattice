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
updated: 2026-12-18T23:21:14Z
budget: 1 agent run (Opus)
goal: markdown-it 14.3.4 everywhere, its parse changes ported
waits_on: none
unblocks: Dependabot PR 4346
---

## Where it stands
Ported and reviewed (cd8c10ee, 1ddcff90); eager growth declared (8ba64ea7, +459 B studio and playground). Docs build still fails on two non-eager ceilings: getting-started engineJsGz 128 B over, studio lintCoreGz 163 B over. Asked the owner (decision card on PR 4353, ask sent to the command center).

## Open questions
- Raise the two ceilings (recommended), find the bytes elsewhere, or stay on 14.3.3.

## Next steps, in order
1. **P1 · Act on the owner's ceiling answer**
   - why: docs-build is red until the ceilings fit
   - where: a raise PR naming PR 4353, or byte cuts
   - done when: CI docs-build is green on PR 4353
   - evidence: route-check numbers
   - verify: the CI check
2. **P2 · Ready the PR, card flow, tell the deps desk**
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
