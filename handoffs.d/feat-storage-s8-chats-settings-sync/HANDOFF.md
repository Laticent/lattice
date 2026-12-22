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
updated: 2026-12-22T00:14:10Z
budget: 1 agent run (Opus; checker a66ea110a13df4296, plan review)
goal: Storage slice 8 — each deck's chat and the roaming settings sync between devices over Drive, merged, never overwritten
waits_on: none
unblocks: none
---

## Where it stands
Two commits pushed: the engine's mergeable files (MergeHooks) with chats (`.lattice/chats/<id>.yjs`, merged into the
chat store in one IndexedDB transaction), then settings (`.lattice/settings.json`, last writer per key, allowlist).
Unit: engine.merge.test.ts 11/11, chat-sync.test.ts 5/5, neighbors 541/541; failing arm 10/11 red with the merge off.
Uncommitted: e2e/drive-sync-chats.spec.ts, the README/plan/CRDT-doc updates and the changeset (item 3).

## Open questions
None.

## Next steps, in order
1. **P1 · Item 3: e2e + docs + changeset**
   - why: proof plan rows 7, 11
   - where: docs/e2e/drive-sync-chats.spec.ts, docs/src/lib/drive-sync/README.md, .changeset/drive-sync-chats-settings.md
   - done when: e2e green on desktop, webkit-phone, gecko, and red on main
   - evidence: the run output in the PR body
   - verify: `E2E_PREBUILT=1 npx playwright test e2e/drive-sync-chats.spec.ts --project=desktop --project=webkit-phone --project=gecko`
2. **P2 · #34 repeat and load, checker review + grade, card**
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
