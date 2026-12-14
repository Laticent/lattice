---
title: 🗄️ Storage A3 · vault trash (7-day grace)
owner: John Luke Picard · session_01DPMMjJWB3QDMtvpRPJtJj7
branch: feat/vault-trash
pr: 4225
role: worker
desk: none
tags:
  - line:storage-vault
  - origin:desk-storage
  - plan:issue-3581
line: storage-vault
state: working
checkpoint: 50% (picard)
updated: 2026-12-14T19:05:54Z
budget: 1 agent runs (Opus)
goal: deleted decks and photos restorable for 7 days
waits_on: CI green, then the card grader
unblocks: the Trash list slice
---

## Where it stands
- Built and pushed, PR #4225 (draft): `remove` holds bytes until `purgeAt`, `restore`, `purge`, the quota retry, erasing bookkeeping removes, and Workspace clears that empty the Trash. README §The Trash; design doc §6.2 and §8; changeset `vault-trash-grace.md`.
- Checker (1 of 2 approved agents, owner event 6da50c16): first pass "fix first" (8 findings), all fixed; re-check SHIP. Its small gaps are closed in 036cc4b2.
- Evidence: 12 mutation arms red; repeat 20/20 and 10/10; load 5/5 at load average 13.5 on 4 cores.
- Real browsers: `docs/e2e/vault.spec.ts` gained a Trash test; 18/18 on desktop, webkit-phone and gecko; its failing arm is red. CI green on 2277cb39 before this commit.

## Open questions
- The desk's brief asked for an IndexedDB `purgeAt` index. That needs a database version bump, which fails every tab open on the old release (`VersionError`) and cannot be undone. Built without it (a scan of the entries store); the ❓ on #4225 asks the owner.

## Next steps, in order
1. **P1 · record the ❓ answer**
   - why: the no-index default can be vetoed
   - where: the ❓ comment on #4225
   - done when: an answer is in answers:
   - evidence: the command-center event id
   - verify: get_event on it
2. **P1 · ready, CI green, card**
   - why: the merge ask needs a graded 🚦 card
   - where: `queue:precheck`, `npm run card`
   - done when: the card is posted on #4225 and `card ready #4225 <sha>` is sent
   - evidence: the card comment
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
- Two shared IndexedDB handles: `close()` closes the index for every vault opened over it; reopen without closing in tests.
- memoryLocks is FIFO: a queued exclusive sweep blocks later shared requests, so a test that gates a shared holder can deadlock itself.
- vitest does not typecheck; run `cd docs && npx tsc --noEmit -p .` (the pre-push hook does).

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Add an IndexedDB version bump without the owner's answer.
