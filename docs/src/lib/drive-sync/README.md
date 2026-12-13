# Drive sync

**The vault's synced paths, mirrored to a `Lattice/` folder in the person's Google Drive, both ways.** Slice 6
(v1) of `engineering/decisions/2026-11-22-local-first-drive-storage.md` (§6.3, §6.4, §10). Behind the same
`localStorage['lattice:drive'] = 'on'` flag as the sign-in (`../drive-auth/README.md`).

| File | What it is |
|---|---|
| `engine.ts` | `SyncEngine`: one cycle (pull, then push), the cadence, the honest status, big files left in Drive |
| `drive-api.ts` | The Drive v3 calls sync makes, the retry rules (seeded, capped backoff; `Retry-After`; a full Drive never retries) |
| `scope.ts` | Which vault paths sync, and the order they move in |
| `store.ts` | The engine's own state (Drive ids, the changes token, paths still to push): IndexedDB `lattice-sync`, one record per account |
| `engine.test.ts` | Two memory vaults as two devices over the fake Drive, on a controlled clock |

The Studio side is `components/studio/drive-sync.ts` (one tab syncs, under the `lattice-drive-sync` Web Lock) and
the account chip (`AccountChip.tsx`), which shows the status and offers Sync now. Every Drive call goes through the
token worker's `drive` op (`../drive-auth/protocol.ts`): the page never holds the token, and the worker refuses
any operation outside `DRIVE_OPS` and any account but the expected one.

## Why a file mirror is enough

Every device writes only its own deck update files (`.lattice/decks/<id>/updates/<device>-<seq>.yjsu`), bases are
named by their content, and Library files never change after they are written. Pulling another device's files into
the vault IS the merge: `DeckVault` applies whatever doc files it finds (`components/studio/deck-vault.ts`, slice 3).

The one file every device writes is `Decks/<id>.md`, and it follows the doc:

- **Lattice wrote it** (its Drive sha256 equals the `ls` stamp in its `appProperties`): never copied in. The deck is
  refreshed from its doc files (`DeckHooks.refresh`), which arrived first (`scope.ts` `rank`).
- **Edited outside Lattice** (bytes that do not match `ls`; Drive's web page cannot edit a `.md`, so this is Drive for
  desktop, an uploaded new version, or another app): the engine walks deck.md's revisions back to the newest one whose
  bytes match `ls` (at most `OUTSIDE_WALK`, 20), and adopts each later revision in order as a Yjs edit, on forks chained
  from the doc state the stamp names (§6.4, a chained base; `deck-doc.ts` `adoptChain`). Each is a synthetic client keyed
  by its Drive revision id, so a second outside edit never re-applies the first, and two devices walking the same
  revisions make the same items. The stamp's `appProperties` name the device (`lh`) and the sha256 (`lhs`) of that
  device's `heads/<device>.json`, a Drive-only copy of its `head.json`, uploaded right after deck.md. After an adoption,
  deck.md goes up again with a fresh stamp even when its bytes match Drive's.
- **Renamed in Drive:** a file Lattice knows keeps its path by its Drive id, so a rename makes neither a second deck nor
  a copy; Lattice goes on writing to it under the name Drive shows.
- **It goes up only when the doc files hold its text**: no pending file for the deck, and a `head.json` whose
  sha256 matches it. `DeckHooks.promoteDue` turns pending edits into an update file once their minute is up (§6.4).

## Deletes

**Only a delete made in Lattice deletes a deck elsewhere.** Deleting a deck uploads a Drive-only tombstone,
`.lattice/deleted/<id>.json`, before deck.md goes to the trash; another device that pulls the tombstone removes the
deck, unless the deck changed there since its last sync, in which case the tombstone goes to the trash and every file
of the deck goes up again (§6.3, "comes back"). A deck made again with that id clears the tombstone. A file gone from
Drive with no tombstone (trashed, moved out of `Lattice/`, a trashed `.lattice/` or `Decks/` folder) is never deleted
here: a deck's files go up again into fresh folders (a trashed folder is forgotten with everything under it), and a
Library file goes up again only if it changed here (§6.4: "the delete never spreads to the decks").

## Format

The root folder carries `appProperties.latticeFormat` (`FORMAT`, 1). A device that finds a higher number stops
(`update-required`) and touches nothing, so a later format (compaction, human file names) never fights a v1 tab.

## What syncs

`Decks/*.md`, `Library/**` except `Library/Audio/` (only the narration cache lives there in v1), and each deck's
`base-*.yjs` and `updates/*.yjsu`. Never: `.lattice/backups/`, `pending/`, `head.json`.

## A cycle

1. **Token.** `status()` from the worker: not valid is `paused`; another account is `mismatch` (ruling 10).
2. **Root.** The stored folder, else the oldest Lattice made (`appProperties.latticeRoot`), else a new one. Two devices
   connecting at once each make one, look again, and both keep the oldest. For `ROOT_SETTLE_MS` (10 minutes) after
   choosing, each cycle looks again, in case Drive's search had not yet shown an older one; finding one, the device
   moves to it and sends everything there.
3. **Pull.** First time: the changes token, then a walk of the tree. After: `changes.list` from the token. Tombstones,
   doc files, then Library, then each deck.md (above). Deletes: above. Doc files that arrive before their deck's
   deck.md make no deck here until the deck.md is live.
4. **Push.** The journal since the last read, plus every path on the first cycle (the startup scan: a write that never
   reached the journal). A path whose sha256 matches what Drive holds is skipped (the same bytes never upload twice).
   Before a deck.md overwrites Drive's copy the engine reads its head (Drive has no compare-and-swap); a copy it has not
   seen is pulled and merged first. A removed path goes to Drive's trash, never a delete.
5. **Status.** `synced` only when nothing is left to push, the token is valid for the right account, and a poll ran
   since the tab last gained focus. Otherwise `syncing`, `offline`, `quota` (pushes stop until Sync now),
   `folder-missing` (its way out is `recreateFolder`, a fresh root and a full upload) or `error`.

**When:** on start, on focus, on Sync now, and on a poll: every 60 s while the tab is visible and used in the last 5
minutes, every 5 minutes after that, never while hidden. A local write that can go up now (an update file, a base, a
Library file) starts a cycle 2 s later, which polls only if the last poll is 30 s old (`POLL_FLOOR_MS`). A save, which
writes the pending file and deck.md every 400 ms, starts nothing: neither can go up before the update file, which the
next poll makes once its minute is up (`promoteDue`). A cycle that finds a Drive head it has not seen asks for one more,
and no more, so a lagging changes feed never spins the engine.

**Synced** counts what waits here too: a pending edit file in any tab of this browser is not synced.

**Big files** (over 5 MB, outside `.lattice/`) stay in Drive as a record (`remoteOnly` in the status) until
`fetchRemote(path)` brings them in.

## Measured

On the fake Drive (its unit prices: write 50, changes 100, metadata 5; §6.3), one device for one hour:

| Editing | Units | Per minute | Where they go |
|---|---|---|---|
| A save every 30 s | 15,195 | 253 | changes 5,900, writes 8,900 (an update file, deck.md and its head file once a minute), metadata 295, list 100 |
| Bursty typing: a save every 400 ms for 20 s, then 10 s still (6,000 saves) | 9,000 | 150 | changes 5,900, writes 3,000 (update files; deck.md waits until typing stops) |

The design puts one tab at 150 a minute: one poll and at most one update file (§6.3). The 30 s case is 253 because deck.md
and its head file go up with each update file. So §6.3's estimates of users per project hold for steady typing and are
about 1.7 times too high for that save-and-pause pattern. These are one device with no downloads; a second device adds
its own polls and downloads.

## Tests

`engine.test.ts` waits on the engines' own `busy()` signal, never a fixed count of ticks, and gives each device a seeded
id, so a failing seed replays (HARD RULE #32). Green 12 of 12 with six suites at once, twice (#34). The failing arms are
in the PR body. It covers: a new deck carried across and edited both ways; two devices editing offline, both edits kept; an
outside edit adopted once when both devices adopt it; a delete carried, and a deck edited here after another device
deleted it coming back; Library files both ways, big ones left in Drive, no second upload of the same bytes; Synced
only after a poll since focus; paused on sign-out; a full Drive and a trashed folder as states with their ways out;
another account refused; the cadence (60 s, 5 minutes, hidden, debounce); 429 and 403 `rateLimitExceeded` retried
with seeded backoff and `Retry-After` (seed 7); a reply lost after Drive did the work; the hour's quota units; and a
seeded property test (seeds 11, 23, 37, 41, 53, 67) of two devices editing at random, online and off, converging with
every edit kept exactly once; then what the review trio found: two LF outside edits in a row adopted once each; a
deck.md trashed or moved, a trashed `.lattice/` and a trashed `Decks/` deleting nothing; a deck.md renamed in Drive
staying one deck with no endless re-check; a delete carried by its tombstone and cleared by a deck made again; not
Synced while an edit waits in a pending file; a newer format stopping sync; and the cost of an hour of bursty typing.

## Known gaps (v1)

- **Library files do not appear on another device yet.** Their bytes go up, but their records (name, size) live in the
  Workbench `assets` store, which does not sync. The same holds for big files: nothing calls `fetchRemote` until a
  device lists media it does not hold.
- **No compaction.** Update files accumulate (about 0.7 MB per heavily edited deck per year, §6.4); one device compacting
  under a lease is the next slice. Until then a NEW device's first walk downloads every update file at 200 units each:
  about 1,500 files for a heavily edited deck after a year, so 20 such decks is about 6M units in one cycle, far past
  Google's 325,000 per user per minute. Compaction must land before sync leaves the flag.
- **The same bytes under two names upload twice.** A path whose bytes match what Drive holds is never sent again, but two
  paths holding the same bytes (the same photo imported twice) are two uploads.
- **A pending edit in a tab that does not sync** waits until that tab saves again after its minute, or closes; the sync
  tab honestly says Syncing until then.
- **No per-slide review** of an outside edit, and no copy rewrite (§9.1): both are the next slice.
- **An outside edit whose stamp's head file is not found** (its upload failed after deck.md's; the next push retries it)
  falls back to a three-way merge from the doc's text, which keeps local edits but is not idempotent across devices.
- **A deck deleted on another device** leaves this tab's open shelf until the next hydrate (the same as a delete in
  another tab today).
- **A real Drive is UNVERIFIED** (HARD RULE #23): every proof here runs on the fake Drive.
