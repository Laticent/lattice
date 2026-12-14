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
updated: 2026-12-14T18:36:47Z
budget: 1 agent runs (Opus)
goal: The vault keeps a deleted deck or photo 7 days (owner, command center event 11467def), restorable, purged oldest first; no UI.
waits_on: the owner's answer on the ❓ (no IndexedDB index, so no version bump); the card grader
unblocks: the Trash list slice (a Deleted tab beside History, design note sent to the command center)
---

## Where it stands
- Built and pushed, PR #4225 (draft): `remove` holds bytes until `purgeAt`, `restore`, `purge`, the quota retry, erasing bookkeeping removes, and Workspace clears that empty the Trash. README §The Trash; design doc §6.2 and §8; changeset `vault-trash-grace.md`.
- Checker (1 of 2 approved agents, owner event 6da50c16): first pass "fix first" (8 findings), all fixed; re-check SHIP. Its small gaps are closed in 036cc4b2.
- Evidence: 12 mutation arms red; repeat 20/20 and 10/10; load 5/5 at load average 13.5 on 4 cores.

## Open questions
- The desk's brief asked for an IndexedDB `purgeAt` index. That needs a database version bump, which fails every tab open on the old release (`VersionError`) and cannot be undone. Built without it (a scan of the entries store); the ❓ on #4225 asks the owner.

## Next steps, in order
1. **P1 · ❓ card + `ask #4225`**
   - why: the no-index choice departs from the brief (SECOND FILTER)
   - where: PR #4225 comment, then the command center
   - done when: the owner's answer is recorded in the living comment's answers: block
   - evidence: the command-center event id
   - verify: get_event on it
2. **P1 · ready, CI green, card**
   - why: the merge ask needs a 🚦 card graded by the card grader (#28; the 2nd approved agent)
   - where: `npm run queue:precheck`, `npm run card`, `workflow/pre-merge-card.md`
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
