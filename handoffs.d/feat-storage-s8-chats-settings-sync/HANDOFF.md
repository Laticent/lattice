---
title: 🗄️ Storage S8 · chats and roaming settings sync
owner: John Luke Picard · session_01DPMMjHcdxLXqQZBe6qZEZU
branch: feat/storage-s8-chats-settings-sync
pr: 4462
role: worker
desk: none
tags:
  - line:storage-vault
  - plan:issue-3581
line: feat-storage-s8-chats-settings-sync
state: working
updated: 2026-12-22T00:53:54Z
budget: 1 agent (Opus checker a66ea110a13df4296)
goal: Storage slice 8 — chats and roaming settings sync over Drive
waits_on: none
unblocks: none
---

## Where it stands
Four work commits pushed: mergeable files with chats, settings, the checker's review fixes (revision walk,
a failed merge retried, per-key validation, fresh local change kept), then e2e + docs + changeset, then the walk found by revision id (checker: row 8).
Unit 408 files / 5783 green; each new test red without its fix. E2E green on desktop, webkit-phone, gecko.

## Open questions
None.

## Next steps, in order
1. **P1 · #34 repeat and load, checker review + grade, card**
   - why: pre-merge card
   - where: PR #4462
   - done when: `card ready #4462 <sha>` sent to the command center
   - evidence: the 🚦 card on the PR
   - verify: `npm run queue:precheck`

## Gotchas met
- chat-sync.test.ts must import chat-engine statically: after `vi.resetModules()` a dynamic import is tab B's copy.
- engine.merge.test.ts needs `// @vitest-environment node` (Blob.arrayBuffer).

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Start S9 (broker): it waits for the vocabulary rename #4403.
