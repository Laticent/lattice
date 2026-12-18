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
updated: 2026-12-18T23:49:07Z
budget: 1 agent run (Opus)
goal: markdown-it 14.3.4 everywhere, its parse changes ported
waits_on: none
unblocks: Dependabot PR 4346
---

## Where it stands
Ported, reviewed, quality ratchet fixed (8911fcbd, helpers; baseline only lowered). Owner chose: PR 4355 (deck links) carries both ceiling raises; byte counts sent to its session. Unit shard 1 red on branch-prune (from PR 4333, not ours): 🧱 sent. Golden-diff divider change is a stale golden on main.

## Open questions
None.

## Next steps, in order
1. **P1 · Send exact bytes once CI docs-build runs on the new head**
   - why: PR 4355 raises the ceilings by our numbers
   - where: the deck links session, PR 4355
   - done when: the session has the final numbers
   - evidence: the docs-build log
   - verify: PR 4355's ledger diff
2. **P2 · Card flow once PR 4355 merges and CI is green**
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
