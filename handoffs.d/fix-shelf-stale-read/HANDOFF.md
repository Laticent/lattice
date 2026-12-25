---
title: 🧪 typed-text:216 two-tab stale deck
owner: John Luke Picard · session_01DPMMjHZoXuK8uJJ6tq4mQe
branch: fix/shelf-stale-read
pr: 4543
role: worker
desk: none
tags: []
line: fix-shelf-stale-read
state: working
updated: 2026-12-25T22:52:42Z
budget: 1 agent run (Opus checker, plan + code review)
goal: fix at root the two-tab stale shelf read behind typed-text-invariant:216 (red on
waits_on: none
unblocks: none
---

## Where it stands
c30cb42a pushed, draft PR #4543. Cause: two reads of a deck from the same shelf in deck-shelf-io.ts; the older read landing first made the newer drop via the `seen` check. Fix: settleRead (newest read still out lands; a failure replays). 6 unit tests: arms red, 30/30 alone, 30/30 under load. Browser runs (desktop x5) in progress.

## Open questions
None.

## Next steps, in order
1. **P1 · browser evidence, then the card**
   - why: claim 6 of the proof plan (no regression on desktop, gecko, webkit-phone)
   - where: docs/e2e/typed-text-invariant.spec.ts, docs/e2e/deck-vault.spec.ts on a build:e2e of c30cb42a's source
   - done when: green at --repeat-each=5 --retries=0; CI green; card posted; `card ready #4543 <sha>` sent to the flake desk
   - evidence: the PR body's Tests section
   - verify: `npx playwright test e2e/typed-text-invariant.spec.ts --project=desktop --repeat-each=5 --workers=2 --retries=0`

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
