---
title: 🗄️ Storage B4 · S6b sync follow-on
owner: John Luke Picard · session_01DPMMjFqscnQ2AnXevV8eeX
branch: feat/vault-sync-follow-on
pr: 4162
role: worker
desk: none
tags:
  - line:storage-vault
  - plan:issue-3581
  - origin:desk-storage
line: storage-vault
state: working
updated: 2026-12-13T22:42:37Z
budget: 0 of 2 agent runs (Opus), 1 checker and 1 card grader (owner, event 944037cc)
goal: the six Drive sync pieces moved out of
waits_on: none
unblocks: sync leaving the flag
shipped: null
read_first: docs/src/lib/drive-sync/README.md
claims:
  - test:docs/e2e/deck-vault.spec.ts#148
  - pr:4159 post-merge steps
---

## Where it stands
P1 compaction is committed (a1c0a72): lease on the deck folder, `compactDoc` + `holds` in deck-doc.ts,
`DeckVault.syncCompact` / `syncDropCompacted`, Drive format 2, README §Compaction, changeset. Unit tests green,
failing arms checked (compaction off, drop off, lease ignored each fail).
P2 photos on other devices is committed: `.lattice/media/<id>.json` records (`media-sync.ts`, checked as a backup
restore is), `putSyncedRow` (one name, one asset), the engine's `LibraryHooks`, big files fetched on open
(`media-remote.ts`), "In your Google Drive" on the card. e2e `drive-sync.spec.ts` "a photo added on one device…"
green on desktop, webkit-phone and gecko.
P3 one file, many names is committed: `saveMedia` reuses a file holding the same bytes; delete and move-back remove it with the last record.
P4 copy is committed: `storage-copy.ts`; Studio storage-panel screenshots still owed.
P5 review is committed: `outside-review.ts` rows and apply, `OutsideReview.tsx`, the synced claim in `deck-vault.ts`, pinned "Before the Drive edit" (`capped`). e2e whole spec 12/12 on desktop, mobile, webkit-phone, gecko; review 12/12 repeat-3 under 4 workers; failing arm red. Shots in scratchpad.

## Open questions
None.

## Next steps, in order
1. **P2 · Photos and videos on other devices, big files on open**
   - why: another device never lists a synced photo
   - where: media-store.ts, a new media-sync.ts
   - done when: B lists A's photo; big ones fetch on open
   - evidence: unit test over the fake Drive; e2e on three engines
   - verify: checker
2. **P3 · One file saved under two names uploads once**
   - why: the same photo imported twice is two uploads
   - where: media-store.ts import path, or the engine push
   - done when: a second import of the same bytes makes no second upload
   - evidence: unit test counting writes
   - verify: checker
3. **P4 · Copy rewrite (§9.1)**
   - why: strings that say nothing leaves the device
   - where: the §2.5 list
   - done when: each string true with or without Drive
   - evidence: screenshots at 1440, 820, 390
   - verify: prose-checker skipped (budget); self-read
4. **P5 · Per-slide review of an outside edit**
   - why: design §7, §6.4 review
   - where: Library / Studio
   - done when: per-slide rows, Apply, Undo
   - evidence: e2e, screenshots
   - verify: checker
5. **P6 · Gates, checker, card; #4159 standup when it merges**
   - why: the merge gate
   - where: the PR
   - done when: card posted, `card ready` sent
   - evidence: the card
   - verify: card grader

## Gotchas met
- The README's measured table had no list row; main already spends 2,000 list units an hour on the 10-minute root
  check. Fixed in P1.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Push to #4159 (parked at the gate, VERY HIGH).
