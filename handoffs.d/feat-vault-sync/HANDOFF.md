---
title: 🗄️ Storage B3 · S6 sync v1
owner: John Luke Picard · session_01DPMMjHShuUMLruEduXTTAr
branch: feat/vault-sync
pr: 4146
role: worker
desk: none
tags:
  - line:storage-vault
  - plan:issue-3581
line: storage-vault
state: working
updated: 2026-12-13T20:06:42Z
budget: 3 agent runs (Opus) of 4 for S6 (trio done; the card grader is the 4th)
goal: S6 sync v1 behind the flag
waits_on: none
unblocks: S8 chats sync, S6b slice
shipped: none yet
read_first: docs/src/lib/drive-sync/README.md; design §6.3, §6.4, §10
claims: test:docs/e2e/deck-vault.spec.ts#148 (inherited P3, waits on a nightly warning naming the path)
---

## Where it stands
Three commits on feat/vault-sync, pushed, draft PR #4146:
1. 79dcd5e the engine (`docs/src/lib/drive-sync/`), the token worker's `drive` op, DeckVault sync hooks, the chip.
2. f7e5939 the two-device e2e (`docs/e2e/drive-sync.spec.ts`), shared Google stubs (`docs/e2e/drive-fixture.ts`), code map.
3. b8208b8 every finding of the adversarial trio (red team, inversion, checker) fixed: tombstone-only deletes, chained
   revision-keyed adoption, saves start no cycles, Synced counts pending, format version, no DELETE, orphan-engine guard.

Unit: 28 sync tests green, 12/12 with six suites at once twice; failing arms recorded in the PR body. Quota: 9,000
units/hour bursty typing, 15,195 at one save per 30 s. E2E: the first desktop run carried a deck A→B and then stopped
on a spec bug (a reloaded tab is paused until the chip is tapped). Second run: desktop and gecko carried the deck,
edits both ways and the offline edit; they failed only because Drive's deck.md lags a push behind (the spec now polls),
and webkit-phone left the Library sheet open (now closed the house way, c3d4a5b). Now green: 3/3 on desktop, webkit-phone, gecko; 6/6 with --repeat-each 2 at 6 workers; the failing arm (A never
reconnects) fails at the poll for A's edit. P1 done.
drive-auth.spec.ts: Connect now expects the sync line (my regression, fixed). Its quiet-pause test times out on
webkit-phone only at 6 workers on this 4-core box: a no-sync control test slows 11.3 s to 51-56 s under the same load;
quiet-pause passes alone (26 s) and 3/3 at 3 workers (41 s). Chip screenshots at 1440, 390, webkit-phone sent.
A/B on main (bac932c, built in a scratch worktree): main's quiet-pause test also fails 6/6 at 6 workers on webkit-phone,
so the timeout is pre-existing, not this PR's; reported to the command center as a 🧱 for the flake desk (#33).
Card grade round 1: MEDIUM (evidence), ceiling HIGH (a real Drive: owner). Raise round 1 done: main A/B, dark shots
at 1440 and 390, touch and webkit-tablet projects select none of these specs; 820 not captured (time-boxed).
Usage level: unknown (no utilization in the transcript's rate_limit events; get_session shows `allowed`).

## Open questions
- Scope split: compaction, per-slide review, §9.1 copy, Library media listed on another device, big-file download on
  open, cross-path dedup move to an S6b slice. To be put to the owner as one ❓ card with the merge ask.

## Next steps, in order
1. **P1 · E2E green on desktop, webkit-phone, gecko (done)**
   - why: §10's proof for slice 6 (two contexts, offline and back)
   - where: docs/e2e/drive-sync.spec.ts
   - done when: green on 3 projects, repeat, load
   - evidence: the Playwright summary in the PR body
   - verify: E2E_PREBUILT=1 playwright, 3 projects
2. **P2 · Card: evidence, grader, raise loop, 🚦 card, ❓ scope split**
   - why: HARD RULE #28; the owner merges from the command center
   - where: PR #4146, npm run card
   - done when: card on head, card ready sent
   - evidence: the card comment
   - verify: `npm run queue:precheck` exits 0
3. **P3 · deck-vault.spec.ts:148 flake (inherited)**
   - why: claimed by this line (#33)
   - where: docs/src/components/studio/deck-vault-move.ts moveDecksIntoVault
   - done when: a nightly names the path; root fix
   - evidence: the warning text from that nightly
   - verify: failing arm, repeat, load

## Gotchas met
- The pre-commit hook runs the full unit suite for a change under tools/ (about 15 minutes); run commits in the background.
- `git commit ... | tail; git push` pushes even when the commit failed: chain with `&&`.
- A reloaded Studio tab starts with sync paused (ruling 9): e2e must tap the chip after a reload.
- Two simultaneous first connects each make a root; the engine re-lists and keeps the oldest.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge, or read "#N merged" as a request to merge.
- Spend a 5th agent on S6 without the owner's OK through the command center.
