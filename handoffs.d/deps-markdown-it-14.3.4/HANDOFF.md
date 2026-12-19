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
updated: 2026-12-19T01:18:13Z
budget: 1 agent run (Opus)
goal: markdown-it 14.3.4 everywhere, its parse changes ported
waits_on: none
unblocks: Dependabot PR 4346
---

## Where it stands
Ported, reviewed, quality ratchet fixed (8911fcbd); main merged in on a baseline.json conflict (a8f60ec5). Eager declaration now +503 B (01f9acc6). CI at f5774847: lint, unit, docs-test green; docs-build red only on the two ceilings PR 4355 raises (final numbers sent: lint core +321 B, getting-started engine +333 B). Branch-prune flake owned by the flake desk.

## Open questions
None.

## Next steps, in order
1. **P1 · After PR 4355 merges, re-run CI**
   - why: docs-build clears only with the raised ceilings
   - where: PR 4353, ci:run label
   - done when: every CI check is green
   - evidence: the check runs
   - verify: npm run queue:precheck exits 0
2. **P2 · Card flow, then tell the deps desk**
   - why: the merge ask needs a graded card
   - where: PR 4353
   - done when: card posted, desk told
   - evidence: the card comment
   - verify: npm run card exits 0

## Gotchas met
- `segno-languages-lib:build` can fail silently under `-s >/dev/null`; check its exit before trusting a test.
- npm 10.9.9 rewrites unrelated libc fields in package-lock.json: edit the root lock surgically.
- A failing deepEqual on 300k-entry views OOMs: compare serialized text.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Push to Dependabot's branch for #4346.
