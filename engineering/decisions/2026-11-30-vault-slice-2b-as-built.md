---
status: shipped
summary: Slice 2b of local-first storage, as built. Narration audio (the spoken sentences read-aloud and the webpage export save so a deck is never voiced or billed twice) keeps its bytes in the storage vault at Library/Audio/<sha256 of the cache key>.<ext>, and only its index in IndexedDB lattice-narration. Clips saved before this slice move once at the first idle moment after boot, after photos and decks, each one read back from the vault and hashed before its old copy goes. A direction switch moves every clip back the same way. The Library gains Media → Audio, which lists every kept clip with play and delete; "All media" counts the clips but lists only photos and videos. The workspace backup holds no narration, so the move writes no backup of its own.
---

# Vault, slice 2b: as built

**Date:** 2026-11-30 · **Design:** `2026-11-22-local-first-drive-storage.md` §6.1, §7, §10 slice 2 ("narration audio")
· **Slice 2:** `2026-11-27-vault-slice-2-as-built.md` (#3582) · **Code:** `docs/src/playground/narration-store.js`,
`docs/src/playground/narration-vault.ts`, `docs/src/components/studio/narration-vault-move.ts`, `AudioShelf.tsx`, `docs/src/lib/vault/shared.ts` · **Plan:** #3581, re-planned onto session A by the
owner on 2026-11-30 (command center event `0f8a7a30-c6d3-4430-a1c4-1db81f941a3a`) · **Status:** shipped

Slice 2 left narration audio where it was (`followups.d/3148-p2`): it has its own store, its own writers and its own
move. This slice moves it, then builds the Library's Audio kind (`followups.d/3581-p2-library-audio-section.md`,
retired here), which the owner held until narration had a vault read (2026-11-27).

## What shipped

1. **Clip bytes in the vault.** A clip is `Library/Audio/<sha256 of its cache key>.<ext>`. The cache key
   (`rung | model·voice | speed | sentence`) cannot be a file name, and its hash is stable, so a re-put of the same
   sentence lands on the same path. The extension follows the clip's MIME type, so the WAV-to-Ogg swap
   (`replaceClip`) writes a new file and removes the old one.
2. **The index stays in IndexedDB.** `lattice-narration`'s `meta` store keeps every row it had (key, size, recency,
   type) and gains `vault`, the file's path. `clipStats`, `readyKeys` and `clipSizes` read only `meta`, so they did not
   change. `touchClips` rewrites `meta` rows, and now spreads each row in the transaction that read it: it used to
   rebuild a row from a list of fields, which would have dropped `vault` and orphaned every clip a bake touched (the
   checker's blocker, caught before the first push). A row is one or the other: `meta.vault` and no `clips` row, or a `clips` row and no
   `meta.vault`.
3. **Every writer and remover keeps the two in step.** A write lands its file, then the row that names it. An
   eviction, a delete or a clear drops the rows, then their files. `clearClips` also empties the folder, so a file a
   dead tab left behind goes with Clear narration audio and Delete everything.
4. **The move at boot.** `settleStorage` (deck-vault-move.ts) runs it after photos and decks, under the media move's
   lock, with slice 2's crash guard (`MAX_DEAD_ATTEMPTS`, `forgiveAttemptOnLeave`, `HUNG_MOVE_MS`). Per clip: read
   its `clips` row, write it to the vault, read it back and hash what was stored, then, in one transaction that
   rereads both rows, point `meta` at the file and drop the `clips` row.
5. **Media → Audio in the Library.** Every kept clip, newest first, as the sentence and its voice, with play and
   delete. The first 100 render, then "Show more". "All media" counts the clips; the Audio kind lists them.

## Where it departs from the plan, and why

- **No backup before the move.** The desk's brief named slice 2's "one backup". The workspace backup
  (`workspace-backup.ts`) has never carried narration, which is regenerable, so a backup written before this move
  would hold none of what it moves. The guard is the read-back: no clip leaves `clips` until the vault returns the
  same bytes.
- **Clips list only under Audio, not in "All" or "All media".** A full cache holds about 2,000 sentences (the 400 MB
  budget, `DEFAULT_BUDGET_BYTES`). Listed beside photos they would bury every photo, which is why the shipped motions
  show only on the Motion tab. "All media" still counts them, as the follow-up asked.
- **Playback never takes the move's lock.** `putClip`, `replaceClip` and `getClip` run on the read-aloud path and never
  wait on it; their races with the move are settled inside IndexedDB transactions instead (below). They can wait on the
  vault opening: the first vault read in a tab waits for the startup scan (What it costs). In the Studio, boot opens the
  vault first; on the library pages that speak (Cadenza, Suono), the first clip read opens it.
- **One vault per tab moved down a layer.** The playground's narration store may not import the Studio (codebase
  structure, layer 12 below 14), so the tab's shared vault opener moved from `media-vault.ts` to
  `docs/src/lib/vault/shared.ts` (`sharedVault`), and `media-vault.ts` re-exports it as `studioVault`. The narration seam
  is `docs/src/playground/narration-vault.ts`; the boot move is `docs/src/components/studio/narration-vault-move.ts`.
- **An ownership sanction.** `LIBRARY_KINDS.media` in `panel-shells.tsx` (media, image, video, audio) reads to the
  security spine census as a copy of its media-element list. It is a filter menu, so `tools/check-ownership.js`
  `SANCTIONED_SPINE_READERS` names it a false match, with that reason.

## Races, and how each ends

Every race ends in at most a cache miss: the sentence is spoken again. None loses a clip that was kept.

- **A clip changes during its move** (replaced, evicted, cleared): the swap's transaction sees a different row,
  leaves it alone, and removes the moved file unless a row now names it.
- **A tab dies between a write's file and its row:** a file no row names. Clear narration audio removes it.
- **An eviction removes a file that a concurrent re-put of the same key just rewrote:** the row names a missing file.
  `getClip` finds it gone, drops the row, and `readyKeys` stops promising that sentence.
- **The vault refuses a write past the origin quota:** the same response as before. The ceiling drops to 80% of what
  is stored, the LRU trims to it, and the write runs once more.

## Undo: the move-back

The same shape as slice 2. `NARRATION_DIRECTION` in `narration-vault.ts` is `'vault'` as shipped; `'rows'` writes new
clips to `clips` and moves every vault clip back at boot. Per clip, the move-back checks the bytes against the row's
size and the vault's SHA-256, writes the `clips` row and drops `meta.vault` in one transaction, and only then removes
the file. A file that does not check out stays, its row keeps naming it, and it still plays. A row whose file is gone
(not found or damaged) has no bytes anywhere to move back: the move-back drops it, counts it as `dropped`, not
`failed`, so the left-behind count can reach 0 (the checker's finding). `getClip` reads the vault
in both directions, so undoing the slice is two releases: one with `'rows'`, then the revert, keeping the vault reader
for one more release. `lattice-narration-storage: rows` in localStorage turns the way back on for one browser, and each
device records what it left behind in `lattice-narration-move-back-left`.

## What it costs

- **The startup scan** hashes every file journaled since it last ran (vault README, "How it is built"), under the
  vault's exclusive lock. SHA-256 in headless Chromium on a desktop core, five runs each, median (min to max): a
  rehearsal's 150 Ogg clips at 25 KB (3.6 MB) cost **3.1 ms** (2.5 to 5.6); 150 raw clips at 225 KB (32 MB) cost
  **34.5 ms** (26.1 to 49.2); the worst case, a bake of 300 raw clips (64 MB) that never re-encoded, costs **43.7 ms**
  (43.1 to 58.3). Reading the blobs back is not in these numbers. Phones: UNVERIFIED.
- **Tombstones and the journal.** Every eviction is a vault remove, which leaves a tombstone, and every write and
  remove adds a journal line. Nothing trims either until sync exists: the index gains about one record per sentence
  ever spoken. At a few hundred bytes a record that is about 2 MB a year for someone who narrates 10,000 sentences.
  Sync (slice 6) owns trimming, and must decide whether `Library/Audio/` goes to Drive at all: a full cache is 400 MB of
  audio that can be spoken again.

## Proof

- **Checker:** one independent checker on the move before the first push: one blocker (`touchClips`), three
  should-fix (the move-back on a gone file, a false comment that Delete everything waits for the move, and the claim that
  playback never waits on the vault), three nits. All fixed or recorded above.
- **Unit:** `narration-store.vault.test.ts`, 24 tests over `openMemoryVault()` and `fake-indexeddb`, beside the 28
  rows tests in `narration-store.test.ts`. Failing arms, each a planted mutation that turned the suite red: the move
  without its read-back check (1 red), eviction keeping files (3), the move-back without its check (1), the swap
  ignoring a changed clip (1), `getClip`'s recency bump rebuilding its row (1), `touchClips` rebuilding rows (2), a gone
  file counted as failed (1). Repeat-green: five runs, 52 of 52. Under load (four CPU burners): three runs, 52 of 52.
  The round trip is seeded (`NARRATION_SEED`, default 20261130) and prints its seed.
- **e2e:** `docs/e2e/library-audio.spec.ts`, four cases, on `desktop` (Chromium), `mobile`, `webkit-phone` and `gecko`:
  16 of 16. Clips seeded the pre-slice way (from a plain page, before any Studio opens):
  - move into the vault at boot, list under Audio, play from the vault, and delete with their file;
  - move back home on the way back, and still play;
  - two Studio tabs booting together move every clip exactly once (one vault file per clip);
  - a tab closed between a clip's vault write and its row swap (its hashing slowed so the close always lands mid-move)
    loses no clip, and the next start finishes the move.
  Failing arms: a move held off by its crash guard turns the move case red; a planted move that drops the old copy
  before the vault copy is checked turns the mid-move case red on `desktop`, `webkit-phone` and `gecko`, naming the lost
  clip. Repeat-green: `--repeat-each=10` on `webkit-phone` and on `desktop`, 40 of 40 each. Under load: `gecko` and
  `desktop`, `--workers=4 --repeat-each=5`, three runs, 40 of 40 each. Two earlier load failures were the spec's own
  timing (an assertion on a 0.3 s clip's Stop button; a Studio opened before the seed moving a clip early) and were
  fixed in the spec, never retried. `webkit-phone` is Linux WebKit: iOS is UNVERIFIED.
- **Neighbors:** every Library, vault, deck-vault and narration e2e spec: 162 passed on `desktop`, `tablet` and `mobile`
  (2 skipped by the header-search spec's own width guard), 142 passed on `webkit-phone`, `webkit-tablet` and `gecko`.

## Left for later

- **Files no row names.** A tab that dies between a write's file and its row, and a narrow race between `getClip`'s
  cleanup and a re-put of the same key, leave a file outside the LRU budget until Clear narration audio. A boot sweep of
  unnamed `Library/Audio/` files would close it, but slice 2's adversarial review rejected sweeps of vault folders once
  sync can bring in files with no local row. Slice 6 decides narration's sync, and with it whether a sweep is safe.
- **The crash guard counts a thrown move as a crash,** as the photo and deck moves do, and a first move past
  `HUNG_MOVE_MS` (5 minutes) whose page then closes counts as dead. A 400 MB cache could take that long on a slow phone.

- **Sync of `Library/Audio/`, and trimming tombstones and the journal:** slice 6.
- **iOS eviction** of narration in the vault on a real device: the devices desk (`followups.d/3148-p2`).
